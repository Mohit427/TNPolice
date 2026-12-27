import { FileUp, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, day, rupees, TYPE, useData } from './api'
import { Band, Button, Level, Loading, Problem, useAction, useApp } from './ui'

export function Upload({ onDone }) {
  const { status, refreshStatus } = useApp()
  const [over, setOver] = useState(false)
  const input = useRef()
  const act = useAction()
  const after = r => { if (r) { refreshStatus(); onDone?.(); location.hash = '#/complaints' } }
  const { say } = useApp()
  const send = async file => { if (!file) return; const r = await act(() => api('/imports', { file })); if (r) say(`${r.added} complaints added${r.skipped ? `, ${r.skipped} skipped as empty or already stored` : ''}. Reading them now.`); after(r) }
  const sample = async () => { const r = await act(() => api('/demo/load', { method: 'POST' })); if (r) say(r.added ? `${r.added} sample complaints added. Reading them now.` : 'The sample complaints are already loaded.'); after(r) }
  return <div className={over ? 'drop over' : 'drop'} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); send(e.dataTransfer.files[0]) }}>
    <input ref={input} type="file" accept=".xlsx,.csv" hidden onChange={e => { send(e.target.files[0]); e.target.value = '' }} />
    <Button kind="torch" icon={FileUp} onClick={() => input.current.click()}>Choose XLSX or CSV</Button>
    <span>or drop the file here</span>
    {status?.demo && <Button onClick={sample}>Load sample complaints</Button>}
  </div>
}

function Highlight({ text, values }) {
  const list = [...new Set(values.filter(v => v.length > 3))].sort((a, b) => b.length - a.length)
  if (!list.length) return text
  const rx = new RegExp(`(${list.map(v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return text.split(rx).map((t, i) => i % 2 ? <mark key={i}>{t}</mark> : t)
}

function Detail({ id, close }) {
  const { tick } = useApp()
  const { data: c, error } = useData(`/complaints/${id}`, { deps: [tick] })
  if (!c) return <aside className="detail">{error ? <Problem error={error} /> : <Loading />}</aside>
  const marks = c.indicators.flatMap(i => [i.value, i.norm, i.value.replace(/^\+91/, ''), i.value.replace(/^https?:\/\//, '').replace(/\/$/, '')])
  return <aside className="detail" aria-label="Complaint">
    <header><h2>{c.complaint_id}</h2><button className="icon" onClick={close} aria-label="Close complaint"><X size={18} /></button></header>
    <p className="muted">{[c.subcategory || c.category, c.district, day(c.reported_on), rupees(c.amount) && `${rupees(c.amount)} lost`].filter(Boolean).join(' · ')}</p>
    <blockquote translate="no"><Highlight text={c.narrative} values={marks} /></blockquote>
    {c.ai_summary && <p className="aisum"><b>AI summary, check it against the complaint above:</b> <span translate="no">{c.ai_summary}</span></p>}
    {Object.keys(c.suspect).length > 0 && <><h3>Suspect fields</h3><dl className="facts">{Object.entries(c.suspect).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="break" translate="no">{v}</dd></div>)}</dl></>}
    <h3>Identifiers found</h3>
    {!c.extraction ? <p className="muted">This complaint is still in the queue.</p> : !c.indicators.length ? <p className="muted">No website, handle, contact or payment ID was found.</p> :
      <table><thead><tr><th>Type</th><th>Value</th><th>Found by</th><th className="num">Complaints</th></tr></thead><tbody>{c.indicators.map(i => <tr key={i.id} title={i.context} translate="no">
        <td>{TYPE[i.type] || i.type}</td><td className="break">{i.site_id ? <a href={`#/websites/${i.site_id}`}>{i.value}</a> : i.value} {i.level && <Level level={i.level} />}</td>
        <td>{i.method === 'pattern' ? 'Pattern' : 'Local AI'}, {Math.round(i.confidence * 100)}%</td><td className="num">{i.complaints}</td></tr>)}</tbody></table>}
    {c.extraction?.victim_details_excluded > 0 && <p className="muted">{c.extraction.victim_details_excluded} detail(s) belonging to the complainant were left out.</p>}
  </aside>
}

export default function Complaints() {
  const { tick } = useApp()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(null)
  const { data, error, reload } = useData(`/complaints?q=${encodeURIComponent(q)}&offset=${page * 50}`, { deps: [tick] })
  return <>
    <Band title="Complaints" actions={<a className="btn" href="/api/export/indicators.xlsx">Export identifiers</a>}><Upload onDone={reload} /></Band>
    <Problem error={error} retry={reload} />
    <div className="toolbar"><input type="search" placeholder="Search complaints, districts or identifiers" aria-label="Search complaints" value={q} onChange={e => { setQ(e.target.value); setPage(0) }} />{data && <span className="muted">{data.total} complaint{data.total === 1 ? '' : 's'}</span>}</div>
    {!data ? !error && <Loading /> : <div className={open ? 'master open' : 'master'}>
      <div className="scroll sheet"><table className="rows"><thead><tr><th>Complaint</th><th>What happened</th><th>District</th><th className="num">Lost</th><th className="num">Identifiers</th></tr></thead>
        <tbody>{data.items.map(c => <tr key={c.id} className={open === c.id ? 'on' : ''} onClick={() => setOpen(c.id)}>
          <td><button className="link">{c.complaint_id}</button><small>{day(c.reported_on)}</small></td><td><b>{c.subcategory || c.category}</b><small className="two-lines" translate="no">{c.narrative}</small></td><td>{c.district}</td><td className="num">{rupees(c.amount)}</td>
          <td className="num">{c.extraction ? c.indicators : 'Waiting'}</td></tr>)}</tbody></table>
        {!data.items.length && <p className="muted empty">{q ? 'No complaint matches this search.' : 'No complaints yet. Add the daily file above.'}</p>}
        {data.total > 50 && <p className="pager"><Button disabled={!page} onClick={() => setPage(page - 1)}>Newer</Button><span>Page {page + 1} of {Math.ceil(data.total / 50)}</span><Button disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Older</Button></p>}</div>
      {open && <Detail key={open} id={open} close={() => setOpen(null)} />}
    </div>}
  </>
}
