import { FileUp } from 'lucide-react'
import { api, rupees, TYPE, useData } from './api'
import { Upload } from './Complaints'
import { Bars, Button, Level, Loading, Problem, useAction, useApp } from './ui'

const n = (x, word) => <><b>{x}</b> {word}{x === 1 ? '' : 's'}</>
const LEVELS = ['Critical', 'High', 'Medium', 'Low', 'Unclear']

export default function Overview() {
  const { status, tick, refreshStatus } = useApp()
  const { data: d, error, reload } = useData('/overview', { deps: [tick] })
  const { data: sites } = useData('/sites', { deps: [tick] })
  const act = useAction()
  if (!d) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const evolve = () => act(async () => { const r = await api('/demo/evolve', { method: 'POST' }); refreshStatus(); return r }, 'The practice site changed its server and UPI ID. Checking it again now.')
  if (!d.complaints && !d.sites) return <section className="first">
    <h1>Start with a complaint file</h1>
    <p>Upload the daily NCRP export. The app finds every website, handle and payment ID in it, checks each website safely, and lists what needs your decision.</p>
    <Upload />
  </section>
  const waiting = (sites || []).filter(s => s.verification === 'Pending' && s.level && s.level !== 'Low')
  const count = l => d.levels.find(x => x.level === l)?.n || 0
  const scored = LEVELS.reduce((a, l) => a + count(l), 0)
  return <>
    <header className="page"><h1>Overview</h1><div className="actions">{status?.demo && <Button onClick={evolve}>Simulate a site change</Button>}<a className="btn primary" href="#/complaints"><FileUp size={16} aria-hidden />Add complaints</a></div></header>
    <p className="summary">{n(d.complaints, 'complaint')} reporting <b>{rupees(d.amount)}</b> lost led to {n(d.sites, 'website')} and {n(d.indicators, 'identifier')}. So far: {n(d.confirmed, 'verified case')}, {n(d.notices, 'drafted notice')} and {n(d.monitored, 'monitored website')}.</p>
    {scored > 0 && <div className="split" role="img" aria-label={LEVELS.map(l => `${count(l)} ${l}`).join(', ')}>
      {LEVELS.filter(count).map(l => <div key={l} className={l.toLowerCase()} style={{ flexGrow: count(l) }}><b>{count(l)}</b>{l}</div>)}</div>}
    <div className="two">
      <section><h2>Waiting for your decision</h2>
        {waiting.length ? <ul className="queue">{waiting.slice(0, 8).map(s => <li key={s.id}><a href={`#/websites/${s.id}`}><Level level={s.level} score={s.score} /><span><b>{s.domain}</b><small>{s.ai_type}</small></span>
          <small>{s.complaints} complaint{s.complaints === 1 ? '' : 's'}</small></a></li>)}</ul> : <p className="muted">Nothing is waiting. New cases appear here when a check finishes.</p>}
        {waiting.length > 8 && <a href="#/websites">See all {waiting.length}</a>}</section>
      <section><h2>Seen in more than one complaint</h2>
        {d.repeat.length ? <table><tbody>{d.repeat.map(r => <tr key={r.type + r.value}><td className="muted">{TYPE[r.type] || r.type}</td><td className="break">{r.value}</td><td className="num">{r.n}</td></tr>)}</tbody></table> : <p className="muted">No identifier repeats yet.</p>}</section>
      <section><h2>Website types</h2><Bars rows={d.types} /></section>
      <section><h2>Most common red flags</h2><Bars rows={d.top_flags} /></section>
    </div>
  </>
}
