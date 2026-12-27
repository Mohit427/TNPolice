import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api, useData, when } from './api'
import { Band, Level, Loading, Problem, useAction, useApp, Verdict } from './ui'

export default function Sites() {
  const { tick, refreshStatus } = useApp()
  const { data, error, reload } = useData('/sites', { deps: [tick] })
  const [q, setQ] = useState('')
  const [level, setLevel] = useState('All')
  const [state, setState] = useState('All')
  const [url, setUrl] = useState('')
  const act = useAction()
  const add = async e => { e.preventDefault(); if (await act(() => api('/sites', { method: 'POST', body: { url } }), 'Website added to the queue.')) { setUrl(''); refreshStatus(); reload() } }
  const list = (data || []).filter(s => (level === 'All' || s.level === level) && (state === 'All' || s.verification === state) && (s.url + s.domain + (s.final_type || s.ai_type || '')).toLowerCase().includes(q.toLowerCase()))
  const n = l => (data || []).filter(s => l === 'All' || s.level === l).length
  return <>
    <Band title="Websites" actions={<><a className="btn" href="/api/export/websites.csv">Export CSV</a><a className="btn" href="/api/export/websites.xlsx">Export XLSX</a></>}><form className="hunt" onSubmit={add}><label htmlFor="hunt">Seen something suspicious? Send the patrol to check it.</label><div><input id="hunt" placeholder="Paste a web address" value={url} onChange={e => setUrl(e.target.value)} /><button className="btn torch" disabled={url.trim().length < 4}><Plus size={16} aria-hidden />Check it</button></div></form></Band>
    <Problem error={error} retry={reload} />
    <div className="toolbar">
      <div className="seg" role="group" aria-label="Risk level">{['All', 'Critical', 'High', 'Medium', 'Low', 'Unclear'].map(l => <button key={l} aria-pressed={level === l} onClick={() => setLevel(l)}>{l !== 'All' && <i className={`dot ${l.toLowerCase()}`} />}{l} <small>{n(l)}</small></button>)}</div>
      <select aria-label="Verification" value={state} onChange={e => setState(e.target.value)}><option value="All">Any review state</option><option>Pending</option><option>Confirmed</option><option>Rejected</option><option>Requires Further Examination</option></select>
      <input type="search" placeholder="Search websites" aria-label="Search websites" value={q} onChange={e => setQ(e.target.value)} />
    </div>
    {!data ? !error && <Loading /> : <div className="scroll sheet"><table className="rows"><thead><tr><th>Risk</th><th>Website</th><th>Suggested type</th><th>Our records</th><th className="num">Complaints</th><th>Review</th><th>Suggested action</th><th>Checked</th></tr></thead>
      <tbody>{list.map(s => <tr key={s.id} onClick={() => { location.hash = `#/websites/${s.id}` }}>
        <td className="riskcell"><Level level={s.level} score={s.score} />{s.level && <i className={`meter ${s.level.toLowerCase()}`}><i style={{ width: `${s.score}%` }} /></i>}</td>
        <td><a href={`#/websites/${s.id}`}>{s.domain}</a><small className="clip">{s.url}</small></td>
        <td>{s.final_type || s.ai_type || (s.error ? 'Check failed' : s.status === 'running' ? 'Checking now' : 'In queue')}{s.availability && s.availability !== 'OK' && <small>{s.availability}</small>}</td>
        <td>{s.domain_status}</td><td className="num">{s.complaints}</td><td><Verdict v={s.verification} /></td><td>{s.action}</td><td className="nowrap muted">{when(s.last_checked)}</td></tr>)}</tbody></table>
      {!list.length && <p className="muted empty">{data.length ? 'No website matches these filters.' : 'No websites yet. They appear here once complaints are read.'}</p>}</div>}
  </>
}
