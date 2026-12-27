import { Fragment, useEffect, useRef, useState } from 'react'
import { api, useData, when } from './api'
import { Band, Button, Loading, Problem, useAction, useApp } from './ui'

function Rules({ d, reload, locked }) {
  const act = useAction()
  const [edit, setEdit] = useState(null)
  const blank = { name: '', grp: 'Website content', weight: 20, target: 'page', patterns: '' }
  const [n, setN] = useState(blank)
  const save = (r, patch) => act(() => api(`/rules/${r.id}`, { method: 'PUT', body: { name: r.name, grp: r.grp, weight: r.weight, enabled: !!r.enabled, patterns: r.patterns, params: r.params, target: r.target, ...patch } }), `${r.name}: saved. It applies from the next check.`).then(reload)
  const groups = [...new Set(d.rules.map(r => r.grp))]
  const add = () => act(() => api('/rules', { method: 'POST', body: { ...n, patterns: n.patterns.split('\n').map(x => x.trim()).filter(Boolean) } }), 'Rule added.').then(ok => { if (ok) { setN(blank); reload() } })
  return <section><h2>Red-flag rules</h2><p className="muted">The weight says how strongly one flag points to fraud, from 0 to 100. Changes apply from the next check of a website.</p>
    <table className="rules"><thead><tr><th>Rule</th><th>Weight</th><th>On</th></tr></thead>{groups.map(g => <tbody key={g}><tr><th colSpan={3} scope="rowgroup">{g}</th></tr>{d.rules.filter(r => r.grp === g).map(r => <Fragment key={r.id}><tr><td>{r.name}{r.kind === 'pattern' && <button className="link" onClick={() => setEdit(edit?.id === r.id ? null : { id: r.id, text: r.patterns.join('\n') })}>Edit words</button>}</td>
      <td className="wt" style={{ '--w': r.weight }}><input type="number" min="0" max="100" aria-label={`Weight of ${r.name}`} defaultValue={r.weight} disabled={locked} onBlur={e => +e.target.value !== r.weight && save(r, { weight: +e.target.value })} /></td>
      <td><input type="checkbox" aria-label={`Use ${r.name}`} checked={!!r.enabled} disabled={locked} onChange={e => save(r, { enabled: e.target.checked })} /></td></tr>
      {edit?.id === r.id && <tr><td colSpan={3}><label>Words or patterns, one per line<textarea rows={7} className="mono" disabled={locked} value={edit.text} onChange={e => setEdit({ ...edit, text: e.target.value })} /></label>{!locked && <Button kind="primary" onClick={() => save(r, { patterns: edit.text.split('\n').map(x => x.trim()).filter(Boolean) }).then(() => setEdit(null))}>Save words</Button>}</td></tr>}</Fragment>)}</tbody>)}</table>
    {!locked && <details><summary>Add a rule</summary><div className="formgrid"><label>Name<input value={n.name} onChange={e => setN({ ...n, name: e.target.value })} /></label><label>Group<select value={n.grp} onChange={e => setN({ ...n, grp: e.target.value })}>{groups.map(g => <option key={g}>{g}</option>)}</select></label>
      <label>Look in<select value={n.target} onChange={e => setN({ ...n, target: e.target.value })}><option value="page">Website text</option><option value="url">Web address</option><option value="complaint">Complaint text</option></select></label><label>Weight<input type="number" min="0" max="100" value={n.weight} onChange={e => setN({ ...n, weight: +e.target.value })} /></label>
      <label className="wide">Words or patterns, one per line<textarea rows={3} value={n.patterns} onChange={e => setN({ ...n, patterns: e.target.value })} /></label><Button kind="primary" disabled={n.name.length < 3 || !n.patterns.trim()} onClick={add}>Add rule</Button></div></details>}</section>
}

function Sources({ d, reload, locked }) {
  const act = useAction()
  const file = useRef(), target = useRef()
  const [n, setN] = useState({ name: '', kind: 'file', location: '', reliability: 70, default_status: 'Reported' })
  return <section><h2>Blacklist sources</h2><p className="muted">Use only sources the unit is authorised to use. A file is a CSV with the columns value, status, category, reason and listed_at, or a plain list. A feed is downloaded only when you press Update.</p>
    <input ref={file} type="file" accept=".csv,.txt" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) act(() => api(`/sources/${target.current}/upload`, { file: f }), 'List loaded.').then(reload) }} />
    <div className="scroll"><table><thead><tr><th>Source</th><th>Reliability</th><th className="num">Entries</th><th>Updated</th><th>On</th><th /></tr></thead><tbody>{d.sources.map(s => <tr key={s.id}><td><b>{s.name}</b><small className="break">{s.note || s.location}</small></td><td>{s.reliability}%</td><td className="num">{s.entries}</td><td>{when(s.last_sync) || 'Never'}</td>
      <td><input type="checkbox" aria-label={`Use ${s.name}`} disabled={locked} checked={!!s.enabled} onChange={e => act(() => api(`/sources/${s.id}/enabled`, { method: 'POST', body: { on: e.target.checked } })).then(reload)} /></td>
      <td>{!locked && <Button onClick={() => s.kind === 'url' ? act(() => api(`/sources/${s.id}/sync`, { method: 'POST' }), 'Source updated.').then(reload) : (target.current = s.id, file.current.click())}>{s.kind === 'url' ? 'Update' : 'Upload list'}</Button>}</td></tr>)}</tbody></table></div>
    {!locked && <details><summary>Add a source</summary><div className="formgrid"><label>Name<input value={n.name} onChange={e => setN({ ...n, name: e.target.value })} /></label><label>Kind<select value={n.kind} onChange={e => setN({ ...n, kind: e.target.value })}><option value="file">List I upload</option><option value="url">Online feed</option></select></label>
      {n.kind === 'url' && <label className="wide">Feed address<input placeholder="https://" value={n.location} onChange={e => setN({ ...n, location: e.target.value })} /></label>}<label>Reliability %<input type="number" min="0" max="100" value={n.reliability} onChange={e => setN({ ...n, reliability: +e.target.value })} /></label>
      <label>Treat entries as<select value={n.default_status} onChange={e => setN({ ...n, default_status: e.target.value })}><option>Confirmed Blacklisted</option><option>Reported</option><option>Suspected</option></select></label>
      <Button kind="primary" disabled={n.name.length < 2} onClick={() => act(() => api('/sources', { method: 'POST', body: n }), 'Source added.').then(ok => { if (ok) { setN({ ...n, name: '', location: '' }); reload() } })}>Add source</Button></div></details>}</section>
}

function Categories({ d, reload, locked }) {
  const act = useAction()
  const [n, setN] = useState({ name: '', kind: 'website_types', keywords: '', notice_template: 'cheating' })
  return <section><h2>Categories</h2><div className="two">{[['website_types', 'Website types'], ['fraud_types', 'Fraud types']].map(([k, t]) => <div key={k}><h3>{t}</h3><ul className="plain">{d[k].map(c => <li key={c.name}>{c.name}<small className="muted">{c.keywords.join(', ')}</small></li>)}</ul></div>)}</div>
    {!locked && <details><summary>Add a category</summary><div className="formgrid"><label>Name<input value={n.name} onChange={e => setN({ ...n, name: e.target.value })} /></label><label>List<select value={n.kind} onChange={e => setN({ ...n, kind: e.target.value })}><option value="website_types">Website type</option><option value="fraud_types">Fraud type</option></select></label>
      <label>Notice wording<select value={n.notice_template} onChange={e => setN({ ...n, notice_template: e.target.value })}>{Object.entries(d.templates).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label className="wide">Keywords, separated by commas<input value={n.keywords} onChange={e => setN({ ...n, keywords: e.target.value })} /></label>
      <Button kind="primary" disabled={n.name.length < 3} onClick={() => act(() => api('/categories', { method: 'POST', body: { ...n, keywords: n.keywords.split(',').map(x => x.trim()).filter(Boolean) } }), 'Category added.').then(ok => { if (ok) { setN({ ...n, name: '', keywords: '' }); reload() } })}>Add category</Button></div></details>}</section>
}

function General({ d, reload, locked }) {
  const act = useAction()
  const [f, set] = useState(null)
  useEffect(() => set({ thresholds: d.thresholds, monitor_hours: d.monitor_hours, llm_enabled: d.ai.enabled, llm_model: d.ai.model || '', authority: d.authority }), [d])
  if (!f) return null
  const t = (k, label) => <label key={k}>{label} from<input type="number" min="1" max="100" disabled={locked} value={f.thresholds[k]} onChange={e => set({ ...f, thresholds: { ...f.thresholds, [k]: +e.target.value } })} /></label>
  return <section><h2>General</h2><div className="formgrid">{t('medium', 'Medium risk')}{t('high', 'High risk')}{t('critical', 'Critical risk')}
    <label>Check monitored sites every (hours)<input type="number" min="1" max="720" disabled={locked} value={f.monitor_hours} onChange={e => set({ ...f, monitor_hours: +e.target.value })} /></label>
    <label>Local AI model<select disabled={locked || !d.ai.installed.length} value={f.llm_model} onChange={e => set({ ...f, llm_model: e.target.value })}>{d.ai.installed.length ? d.ai.installed.map(m => <option key={m}>{m}</option>) : <option value="">None found</option>}</select>{d.ai.reason && <small>{d.ai.reason}</small>}</label>
    <label className="radio"><input type="checkbox" disabled={locked} checked={f.llm_enabled} onChange={e => set({ ...f, llm_enabled: e.target.checked })} />Use the local AI</label>
    <label>Office name on notices<input disabled={locked} value={f.authority.office} onChange={e => set({ ...f, authority: { ...f.authority, office: e.target.value } })} /></label><label>Office address<input disabled={locked} value={f.authority.address} onChange={e => set({ ...f, authority: { ...f.authority, address: e.target.value } })} /></label>
    {!locked && <Button kind="primary" onClick={() => act(() => api('/settings', { method: 'PUT', body: f }), 'Settings saved.').then(reload)}>Save</Button>}</div></section>
}

function Domains({ d, reload }) {
  const { can } = useApp()
  const act = useAction()
  const [n, setN] = useState({ domain: '', status: 'Blacklisted', notes: '' })
  return <section><h2>Domain register</h2><p className="muted">What the unit already knows about a domain. New complaints are compared with this list.</p>
    {can('officer') && <div className="formgrid"><label>Domain<input value={n.domain} onChange={e => setN({ ...n, domain: e.target.value })} /></label><label>Status<select value={n.status} onChange={e => setN({ ...n, status: e.target.value })}>{['Blacklisted', 'Previously Reported', 'Under Monitoring', 'Previously Actioned', 'Whitelisted'].map(x => <option key={x}>{x}</option>)}</select></label><label>Notes<input value={n.notes} onChange={e => setN({ ...n, notes: e.target.value })} /></label>
      <Button kind="primary" disabled={!n.domain.includes('.')} onClick={() => act(() => api('/domains', { method: 'POST', body: n }), 'Domain saved.').then(ok => { if (ok) { setN({ ...n, domain: '', notes: '' }); reload() } })}>Save domain</Button></div>}
    <div className="scroll tall"><table><tbody>{d.domains.map(x => <tr key={x.domain}><td>{x.domain}</td><td>{x.status}</td><td>{x.action_taken || x.notes}</td><td className="muted">{x.source}</td></tr>)}</tbody></table></div></section>
}

function Accounts() {
  const { user } = useApp()
  const act = useAction()
  const { data, error, reload } = useData('/users')
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const save = (a, patch) => act(() => api(`/users/${a.id}`, { method: 'PUT', body: { role: a.role, approved: !!a.approved, ...patch } }), 'Account saved.').then(reload)
  return <section><h2>Accounts</h2><p className="muted">People who signed up. A blocked account can't log in, and is logged out at once.</p>
    <div className="scroll"><table className="accounts"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Can log in</th></tr></thead><tbody>{data.map(a => <tr key={a.id}><td translate="no">{a.name}</td><td translate="no">{a.username}</td>
      <td><select aria-label={`Role of ${a.username}`} disabled={a.id === user.id} value={a.role} onChange={e => save(a, { role: e.target.value })}><option value="analyst">Analyst</option><option value="officer">Officer</option><option value="admin">Admin</option></select></td>
      <td><input type="checkbox" aria-label={`Let ${a.username} log in`} disabled={a.id === user.id} checked={!!a.approved} onChange={e => save(a, { approved: e.target.checked })} /></td></tr>)}</tbody></table></div></section>
}

export default function Settings() {
  const { can } = useApp()
  const { data: d, error, reload } = useData('/settings')
  const [tab, setTab] = useState('rules')
  if (!d) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const locked = !can('admin'), P = { rules: Rules, general: General, sources: Sources, categories: Categories, domains: Domains, accounts: Accounts }[tab]
  return <><Band title="Settings">{locked && <p className="lead">You can view these settings. An administrator can change them.</p>}
    <div className="tabs" role="tablist">{[['rules', 'Red-flag rules'], ['general', 'General'], ['sources', 'Blacklist sources'], ['categories', 'Categories'], ['domains', 'Domain register'], ...(locked ? [] : [['accounts', 'Accounts']])].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div></Band>
    <div role="tabpanel" className="narrow"><P d={d} reload={reload} locked={locked} /></div></>
}
