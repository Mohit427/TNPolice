import { ArrowLeft, Check, Download, FileText, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { tr, trList } from './lang'
import { useEffect, useState } from 'react'
import { api, day, inline, rupees, useData, when } from './api'
import { Decode, Lens } from './motion'
import { Button, Facts, Level, Loading, Problem, Score, useAction, useApp, Verdict } from './ui'

const DECISIONS = [['accept', 'Accept the suggested category'], ['modify', 'Choose a different category'], ['benign', 'Mark as benign, a false positive'], ['reject', 'Reject the suggestion'], ['examine', 'Needs further examination']]

function Shots({ s }) {
  const pages = s.run.data.pages
  const [i, setI] = useState(0)
  const p = pages[i]
  const file = (kind, sha) => s.evidence.find(e => e.kind === kind && e.sha256 === sha)
  const shot = p.screenshot && file('screenshot', p.screenshot.sha256)
  return <section className="shots">
    {pages.length > 1 && <div className="seg" role="group" aria-label="Pages opened">{pages.map((x, n) => <button key={n} aria-pressed={n === i} onClick={() => setI(n)}>{new URL(x.final_url || x.url).pathname}</button>)}</div>}
    {shot ? <a href={`/api/evidence/${shot.id}`} target="_blank" rel="noreferrer" title="Open the full screenshot"><span className="bar">{p.final_url}</span><Lens src={`/api/evidence/${shot.id}`} alt={`Screenshot of ${p.final_url}`} /></a>
      : <div className="noshot"><b>{p.outcome}</b><span>The page could not be captured. The attempt was recorded on {when(p.accessed_at)}.</span></div>}
    <Facts rows={[['Opened', p.url], p.final_url && p.final_url !== p.url && ['Ended at', p.final_url], ['Result', p.outcome + (p.http_status ? `, HTTP ${p.http_status}` : '') + (p.scheme ? `, ${p.scheme}` : '')],
      p.redirects.length > 0 && ['Redirects', p.redirects.map(r => `${r.url} (${r.status})`).join(' → ')], ['Captured', when(p.accessed_at)], shot && ['SHA-256', <code>{shot.sha256}</code>],
      p.forms.length > 0 && ['Form asks for', <span translate="no">{p.forms.flatMap(f => f.inputs.map(x => x.label || x.name || x.type)).join(', ')}</span>]]} />
    {p.text && <details><summary>Text on the page</summary><p className="pre" translate="no">{p.text}</p></details>}
  </section>
}

// What a flag rests on is mostly quoted from the website. The app words a few of these itself, and only those are translated
const OWN = /^(Created \d{4}-|Genuine domain: |\d+ days old$|No HTTPS service|Fee requested before the loan$|Gift card or voucher$)/
const PAID_BY = ['Cryptocurrency', 'Payment details are written', 'A government body', 'An employer']
const ownWords = f => OWN.test(f.evidence) ? tr(f.evidence) : PAID_BY.some(x => f.reason.startsWith(x)) ? trList(f.evidence) : f.evidence

function Flags({ s, reload }) {
  const act = useAction()
  const set = (f, state) => act(() => api(`/sites/${s.id}/flags/${f.id}`, { method: 'POST', body: { state: f.officer_state === state ? 'unreviewed' : state } })).then(reload)
  const all = () => act(async () => { for (const f of s.flags.filter(f => f.officer_state === 'unreviewed')) await api(`/sites/${s.id}/flags/${f.id}`, { method: 'POST', body: { state: 'confirmed' } }) }, 'Remaining flags confirmed.').then(reload)
  const groups = [...new Set(s.flags.map(f => f.grp))], g = s.run.data.risk.groups
  if (!s.flags.length) return <section><h2>Red flags</h2><p className="muted">None of the {s.run.data.risk.applicable} checks raised a flag.</p></section>
  return <section><header className="sub"><h2>Red flags</h2>{s.flags.some(f => f.officer_state === 'unreviewed') && <Button onClick={all}>Confirm the rest</Button>}</header>
    <p className="muted">{s.run.data.risk.flags} of {s.run.data.risk.applicable} checks raised a flag. Reject any you disagree with and the score updates. {s.run.data.risk.not_checked.length} checks could not be made on this site.</p>
    {groups.map(grp => <div key={grp} className="flaggroup"><h3>{grp} <small>{g[grp].flags} of {g[grp].applicable}</small></h3><ul>{s.flags.filter(f => f.grp === grp).map(f => <li key={f.id} className={f.officer_state}>
      <span className="weight" title="Weight of this flag, out of 100">{f.weight}<i style={{ height: `${f.weight}%` }} /></span><div><b>{f.name}</b><p>{f.reason}</p>{f.evidence && <q>{ownWords(f)}</q>}</div>
      <span className="pair"><button aria-pressed={f.officer_state === 'confirmed'} aria-label={`Confirm: ${f.name}`} title="Confirm" onClick={() => set(f, 'confirmed')}><Check size={16} /></button>
        <button aria-pressed={f.officer_state === 'rejected'} aria-label={`Reject: ${f.name}`} title="Reject" onClick={() => set(f, 'rejected')}><X size={16} /></button></span></li>)}</ul></div>)}
  </section>
}

function Review({ s, reload }) {
  const { data: cfg } = useData('/settings')
  const act = useAction()
  const [b, set] = useState({ decision: 'accept', final_type: s.run.ai_type, final_fraud: s.run.ai_fraud, remarks: '', supporting: '' })
  const [again, setAgain] = useState(false)
  const done = s.verification !== 'Pending' && !again
  const save = () => act(() => api(`/sites/${s.id}/review`, { method: 'POST', body: b }), 'Decision saved.').then(ok => { if (ok) { setAgain(false); reload() } })
  const cls = s.run.data.classification
  return <section className="panel"><h2>Officer decision</h2>
    {done ? <><Facts rows={[['Decision', <Verdict v={s.verification} />], s.final_type && ['Website type', s.final_type], s.final_fraud && ['Fraud type', s.final_fraud], s.remarks && ['Remarks', <span translate="no">{s.remarks}</span>], ['By', `${s.reviewed_by}, ${when(s.reviewed_at)}`]]} /><Button onClick={() => setAgain(true)}>Change decision</Button></> : <>
      <p>Suggested: <b>{s.run.ai_type}</b>, {s.run.ai_fraud.toLowerCase()}. Confidence {Math.round(s.run.ai_confidence * 100)}%.</p>
      <p className="muted"><span translate={cls.reason === cls.rules?.reason ? undefined : 'no'}>{cls.reason}</span> {cls.agreement === false && `The rules suggested “${cls.rules.type}” and the local AI suggested “${cls.ai.type}”, so check this one closely.`}</p>
      <fieldset><legend>Your decision</legend>{DECISIONS.map(([k, label]) => <label key={k} className="radio"><input type="radio" name="decision" checked={b.decision === k} onChange={() => set({ ...b, decision: k })} />{label}</label>)}</fieldset>
      {b.decision === 'modify' && cfg && <><label>Website type<select value={b.final_type} onChange={e => set({ ...b, final_type: e.target.value })}>{cfg.website_types.map(c => <option key={c.name}>{c.name}</option>)}</select></label>
        <label>Fraud type<select value={b.final_fraud} onChange={e => set({ ...b, final_fraud: e.target.value })}>{cfg.fraud_types.map(c => <option key={c.name}>{c.name}</option>)}</select></label></>}
      <label>Remarks{b.decision !== 'accept' && ' (required)'}<textarea rows={3} value={b.remarks} onChange={e => set({ ...b, remarks: e.target.value })} /></label>
      <label>Supporting evidence<textarea rows={2} placeholder="File numbers, statements or links" value={b.supporting} onChange={e => set({ ...b, supporting: e.target.value })} /></label>
      <div className="actions"><Button kind="primary" onClick={save} disabled={b.decision !== 'accept' && !b.remarks.trim()}>Save decision</Button>{again && <Button onClick={() => setAgain(false)}>Cancel</Button>}</div></>}
  </section>
}

function Notice({ s, reload }) {
  const { can } = useApp()
  const act = useAction()
  const [to, setTo] = useState(0)
  const confirmed = s.flags.filter(f => f.officer_state === 'confirmed').length
  const benign = (s.final_type || '').startsWith('Benign')
  if (benign) return null
  const why = !can('officer') ? 'An officer can draft the notice.' : s.verification !== 'Confirmed' ? 'Confirm a category first.' : !confirmed ? 'Confirm at least one red flag first. The notice lists only confirmed flags.' : null
  return <section className="panel"><h2>Section 79(3)(b) notice</h2>
    {why ? <p className="muted">{why}</p> : <><label>Send to<select value={to} onChange={e => setTo(+e.target.value)}>{s.addressees.map((a, i) => <option key={i} value={i}>{a.role}: {a.name.replace('The Grievance Officer, ', '')}</option>)}</select></label>
      <Button kind="primary" icon={FileText} onClick={() => act(() => api(`/sites/${s.id}/notices`, { method: 'POST', body: { addressee: to } }), 'Draft notice created.').then(reload)}>Draft notice from {confirmed} flag{confirmed === 1 ? '' : 's'}</Button></>}
    {s.notices.map(n => <div key={n.id} className="noticefile"><b>{n.ref}</b><small>{n.addressee}</small><div className="actions"><a className="btn" href={`/api/notices/${n.id}/docx`}><Download size={15} aria-hidden />DOCX</a><a className="btn" href={`/api/notices/${n.id}/pdf`}><Download size={15} aria-hidden />PDF</a></div>
      {n.sent_at ? <small>Recorded as issued by {n.sent_by}, {when(n.sent_at)}</small> : can('officer') && <button className="link" onClick={() => act(() => api(`/notices/${n.id}/sent`, { method: 'POST' }), 'Recorded. The domain is now marked as previously actioned.').then(reload)}>Record as signed and issued</button>}</div>)}
  </section>
}

function Domain({ d }) {
  const { net, pages } = d, r = net.registration, h = net.hosting || {}, c = net.ssl
  return <div className="two"><section><h2>Registration</h2><Facts rows={[['Domain', net.queried_domain], ['Registrar', r.registrar], ['Created', r.created && `${day(r.created)}, ${net.age_days} days ago`], ['Expires', day(r.expires)], ['Status', r.status.join(', ')], ['Registrant', r.registrant], ['Abuse contact', r.abuse_email], ['Contact email', r.contact_email], ['Source', r.source]]} /></section>
    <section><h2>Hosting and DNS</h2><Facts rows={[['IP address', net.dns.A.concat(net.dns.AAAA).join(', ')], ['Provider', h.org], ['ASN', h.asn], ['Country', h.country], ['CDN or proxy', pages[0].cdn || 'None detected'], ['Name servers', net.dns.NS.join(', ')], ['Mail servers', net.dns.MX.join(', ')], net.dns.CNAME.length > 0 && ['CNAME', net.dns.CNAME.join(', ')]]} /></section>
    <section><h2>SSL certificate</h2>{c.present ? <Facts rows={[['Valid', c.valid ? 'Yes' : `No: ${c.error}`], ['Issuer', c.issuer], ['Issued to', c.subject], ['Valid from', day(c.not_before)], ['Valid until', day(c.not_after)], ['Fingerprint', <code>{c.fingerprint}</code>]]} /> : <p className="muted">{c.error || 'No certificate.'}</p>}</section>
    <section><h2>Blacklists and look-alikes</h2><Facts rows={[['Blacklist result', d.blacklist.status], ['Sources checked', d.blacklist.checked.join(', ')], ...d.blacklist.matches.map(m => [m.source, `${m.status}. ${m.reason || m.category || 'No reason given'}. Listed ${day(m.listed_at)}. Reliability ${m.reliability}%`]), d.blacklist.related.length > 0 && ['Related listings', d.blacklist.related.map(x => x.value).join(', ')], ['Our records', d.domain_status.all.join(', ')]]} />
      {d.lookalikes.length > 0 && <ul className="plain">{d.lookalikes.map(l => <li key={l.match + l.how}><b>{l.how}</b> of {l.match} ({l.domain})</li>)}</ul>}</section></div>
}

function Payment({ s }) {
  const p = s.run.data.payment, ids = new Set(s.flags.map(f => f.rule_id)), v = s.verified.payment
  const yes = k => ids.has(k) ? 'Yes' : 'No'
  return <div className="two"><section><h2>Payment risk</h2><p><Level level={v.level} score={v.score} /></p><Facts rows={[['Payment modes', p.modes.join(', ') || 'None seen'], ['Payment gateway', p.gateways.map(g => `${g.name} (${g.domain})`).join(', ') || 'Not identified'], ['Gateway domain', p.gateways[0]?.domain || p.links[0]?.domain], ['Beneficiary', p.beneficiaries.length ? `Visible: ${p.beneficiaries.join(', ')}` : 'Not visible'],
    ['Anonymous payment', yes('anon_transfer')], ['Suspicious payment', s.flags.some(f => f.grp === 'Payment') ? 'Yes' : 'No'], ['Unauthorised gateway', ids.has('unauthorised_gateway') ? 'Requires verification' : ids.has('unknown_gateway') ? 'Requires verification' : 'No'], ['Payment red flags', `${v.flags} of ${v.applicable}`]]} /></section>
    <section><h2>Where the money goes</h2>{p.upis.length + p.bank_accounts.length + p.wallets.length === 0 ? <p className="muted">No account to pay into is shown on the pages we opened.</p> :
      <table><thead><tr><th>Identifier</th><th>Name shown</th><th>Found in</th></tr></thead><tbody>{p.upis.map(u => <tr key={u.upi}><td className="break">{u.upi}</td><td translate="no">{u.name}</td><td>{u.via.join(', ')}</td></tr>)}{p.bank_accounts.map(a => <tr key={a}><td>{a}</td><td translate="no">{p.beneficiaries[0]}</td><td>text{p.ifsc[0] && `, IFSC ${p.ifsc[0]}`}</td></tr>)}{p.wallets.map(w => <tr key={w}><td className="break">{w}</td><td /><td>text</td></tr>)}</tbody></table>}
      {p.links.map(l => <p key={l.url} className="break">Payment link “{l.label || l.via}” leads to <b>{l.domain}</b></p>)}
      <div className="qrs">{s.evidence.filter(e => e.kind === 'qr').map(e => <figure key={e.id}><img src={`/api/evidence/${e.id}`} alt="Payment QR code captured from the page" /><figcaption>QR on {new URL(e.url).pathname}</figcaption></figure>)}</div></section></div>
}

function Links({ d }) {
  const by = {}
  d.related.shared.forEach(r => { (by[r.domain] ??= { ...r, via: [] }).via.push(`${inline(r.kind)} ${r.kind === 'certificate' ? r.value.slice(0, 12) : ['redirect', 'payment_domain'].includes(r.kind) ? '' : r.value}`.trim()) })
  const list = Object.values(by)
  return <><section><h2>Linked websites</h2>{list.length ? <table><thead><tr><th>Domain</th><th>Standing</th><th>Shares</th></tr></thead><tbody>{list.map(r => <tr key={r.domain}><td>{r.domain}</td><td>{r.standing}</td><td className="break">{r.via.join('; ')}</td></tr>)}</tbody></table> : <p className="muted">No shared server, account or contact with another website in our records.</p>}</section>
    {d.similar.length > 0 && <section><h2>Similar wording</h2><table><tbody>{d.similar.map(x => <tr key={x.domain}><td>{x.domain}</td><td><Level level={x.level} /></td><td className="num">{Math.round(x.similarity * 100)}% the same</td></tr>)}</tbody></table></section>}
    {d.related.payee_complaints.length > 0 && <section><h2>Payment ID in other complaints</h2><ul className="plain">{d.related.payee_complaints.map((x, i) => <li key={i}>{x.value} in complaint {x.complaint_id}</li>)}</ul></section>}</>
}

export default function Case({ id }) {
  const { tick, refreshStatus, status } = useApp()
  const { data: s, error, reload } = useData(`/sites/${id}`, { deps: [tick] })
  const [tab, setTab] = useState('evidence')
  const [check, setCheck] = useState(null)
  const act = useAction()
  useEffect(() => { document.title = s ? `${s.domain}, Cyber Patrol` : 'Cyber Patrol'; return () => { document.title = 'Cyber Patrol' } }, [s?.domain])
  if (!s) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const busy = ['queued', 'running', 'rechecking'].includes(s.status)
  const recheck = () => act(() => api(`/sites/${id}/recheck`, { method: 'POST' }), 'Checking the website again.').then(() => { refreshStatus(); reload() })
  const watch = () => act(() => api(`/sites/${id}/monitor`, { method: 'POST', body: { on: !s.monitored } }), s.monitored ? 'Monitoring stopped.' : 'Monitoring started.').then(reload)
  const verify = () => act(async () => { const r = await api(`/sites/${id}/integrity`); setCheck(r) })
  const TABS = [['evidence', 'Evidence and flags'], ['payment', 'Payment'], ['domain', 'Domain and hosting'], ['links', 'Linked sites'], ['agent', 'Agent log'], ['history', `History${s.alerts.length ? ` (${s.alerts.length})` : ''}`]]
  const d = s.run?.data
  return <>
    <div className="band case"><a className="back" href="#/websites"><ArrowLeft size={16} aria-hidden />Websites</a>
    <header className="page case"><div><h1><Decode text={s.domain} /></h1><p className="break muted">{s.url}</p></div>
      <div className="actions"><Button icon={RefreshCw} disabled={busy} onClick={recheck}>{busy ? 'Checking' : 'Check again'}</Button><Button onClick={watch}>{s.monitored ? 'Stop monitoring' : 'Monitor'}</Button>{s.run && <><Button icon={ShieldCheck} onClick={verify}>Verify evidence</Button><a className="btn" href={`/api/sites/${id}/bundle`}><Download size={16} aria-hidden />Evidence ZIP</a></>}</div></header>
    {s.run && <div className="verdictline"><Score level={s.verified.level} score={s.verified.score} /><Facts rows={[['Red-flag percentage', `${s.verified.percentage}%, ${s.verified.flags} of ${d.risk.applicable} checks`], ['Payment risk', `${Math.round(s.verified.payment.score)}%, ${s.verified.payment.flags} flags`], ['Category', s.final_type || `${s.run.ai_type} (suggested)`], ['Our records', d.domain_status.status], ['Complaints', s.complaints.map(c => `${c.complaint_id}${c.amount ? `, ${rupees(c.amount)}` : ''}`).join('; ') || s.origin || 'Added by hand'], ['Suggested action', d.action]]} /></div>}</div>
    {check && <p className={check.every(c => c.ok) ? 'ok' : 'problem'} role="status">{check.every(c => c.ok) ? `All ${check.length} evidence files match the hashes taken at capture.` : check.filter(c => !c.ok).map(c => `${c.path}: ${c.problem}`).join('. ')}</p>}
    {s.error && <p className="problem" role="alert">The last check stopped with an error: {s.error}</p>}
    {!s.run ? <section><h2>{busy ? 'The agent is working on this site' : 'No result yet'}</h2><Trace list={s.trace} /></section> : <>
      {s.availability !== d.pages[0].outcome && s.availability && <p className="problem">On the latest check the site could not be read: {s.availability}. The last good capture is shown below.</p>}
      {d.net.simulated && <p className="muted">Practice website. Its registration and hosting details are simulated.</p>}
      <div className="tabs" role="tablist">{TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}</div>
      <div className="casegrid"><div role="tabpanel">
        {tab === 'evidence' && <><Shots s={s} key={s.run.id} /><Flags s={s} reload={reload} /></>}
        {tab === 'payment' && <Payment s={s} />}{tab === 'domain' && <Domain d={d} />}{tab === 'links' && <Links d={d} />}
        {tab === 'agent' && <section><h2>What the agent did, and why</h2><Trace list={s.trace} /></section>}
        {tab === 'history' && <History s={s} />}</div>
        <aside><Review key={s.run.id + s.verification} s={s} reload={reload} /><Notice s={s} reload={reload} /></aside></div></>}
  </>
}

// The local AI's reason for opening a link ends the line and stays in its own words
const CHOSE = 'Chosen by the local AI: '
const ownLine = s => {
  const i = s.indexOf(CHOSE); if (i < 0) return tr(s)
  const from = i + CHOSE.length, shot = s.lastIndexOf('Screenshot stored, SHA-256 '), end = shot > from ? shot : s.length
  return tr(s.slice(0, from)) + s.slice(from, end) + tr(s.slice(end))
}
const Trace = ({ list }) => list.length ? <ol className="trace">{list.map((t, i) => <li key={i} className={t.status}><time>{t.at.slice(11, 19)}</time><div><b>{t.step}</b><p className="break" translate="no">{ownLine(t.detail)}</p></div></li>)}</ol> : <p className="muted">Waiting for its turn in the queue.</p>

const History = ({ s }) => <><section><h2>Changes found</h2>{s.alerts.length ? <ul className="alerts">{s.alerts.map(a => <li key={a.id}><span className={`sev ${a.severity}`}>{a.kind}</span><p>{a.message}</p><time>{when(a.created_at)}</time></li>)}</ul> : <p className="muted">No changes since the first check. Turn on monitoring to check this site on a schedule.</p>}</section>
  <section><h2>Checks</h2><table><tbody>{s.history.map(h => <tr key={h.id}><td>{when(h.finished_at)}</td><td>{h.kind === 'recheck' ? 'Repeat check' : 'First check'}</td><td><Level level={h.level} score={h.score} /></td></tr>)}</tbody></table></section>
  {s.reviews.length > 0 && <section><h2>Decisions</h2><table><tbody>{s.reviews.map(r => <tr key={r.id}><td>{when(r.at)}</td><td>{r.by_user}</td><td>{DECISIONS.find(x => x[0] === r.decision)[1]}</td><td>{r.final_type}</td><td translate="no">{[r.remarks, r.supporting].filter(Boolean).join(' · ')}</td></tr>)}</tbody></table></section>}</>
