import { ArrowRight, FileUp } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { api, rupees, TYPE, useData } from './api'
import { current } from './lang'
import { Upload } from './Complaints'
import { Count } from './motion'
import { Band, Bars, Button, Level, Loading, Problem, useAction, useApp } from './ui'

const n = (x, word) => <><b><Count to={x} /></b> {word}{x === 1 ? '' : 's'}</>
const LEVELS = ['Critical', 'High', 'Medium', 'Low', 'Unclear']

const DataCity = lazy(() => import('./DataCity'))
const TOP = 24
/** The flat version of the city, for computers without 3D. */
function Skyline({ sites }) {
  const [hot, setHot] = useState(null)
  const list = sites.filter(s => s.level).sort((a, b) => b.score - a.score)
  const on = s => ({ onMouseEnter: () => setHot(s), onFocus: () => setHot(s), onMouseLeave: () => setHot(null), onBlur: () => setHot(null) })
  if (!list.length) return null
  return <><ul className="skyline">{list.slice(0, TOP).map((s, i) => <li key={s.id} style={{ '--i': i }}><a href={`#/websites/${s.id}`} className={s.level.toLowerCase()} {...on(s)} aria-label={`${s.domain}, ${s.level} risk${s.level === 'Unclear' ? '' : `, score ${Math.round(s.score)}`}`}>
      <b>{s.level === 'Unclear' ? '?' : Math.round(s.score)}</b><i style={{ height: `${10 + s.score * 1.5}px` }} /><span>{s.domain}</span></a></li>)}</ul>
    <p className="under" aria-hidden>{hot ? <><b>{hot.domain}</b> {hot.level}{hot.level === 'Unclear' ? ', could not be read' : ` risk. ${hot.final_type || hot.ai_type}`}</> : `Each building is a website. The taller it stands, the higher its risk.${list.length > TOP ? ` Showing the top ${TOP}.` : ''}`}</p></>
}

export default function Overview() {
  const { status, tick, refreshStatus } = useApp()
  const { data: d, error, reload } = useData('/overview', { deps: [tick] })
  const { data: sites } = useData('/sites', { deps: [tick] })
  const [level, setLevel] = useState(null)
  const [flat, setFlat] = useState(false)
  const act = useAction()
  if (!d) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const evolve = () => act(async () => { const r = await api('/demo/evolve', { method: 'POST' }); refreshStatus(); return r }, 'The practice site changed its server and UPI ID. Checking it again now.')
  if (!d.complaints && !d.sites) return <><Band title="Start with a complaint file" className="first"><p className="summary">Upload the daily NCRP export. The app finds every website, handle and payment ID in it, checks each website safely, and lists what needs your decision.</p></Band><section className="firstdrop"><Upload /></section></>
  const ranked = (sites || []).filter(s => s.level).sort((a, b) => a.score - b.score)
  const waiting = (sites || []).filter(s => s.verification === 'Pending' && s.level && s.level !== 'Low')
  const count = l => d.levels.find(x => x.level === l)?.n || 0
  const scored = LEVELS.reduce((a, l) => a + count(l), 0)
  return <>
    <Band title="Overview" className="tall" actions={<>{status?.demo && <Button onClick={evolve}>Simulate a site change</Button>}<a className="btn torch" href="#/complaints"><FileUp size={16} aria-hidden />Add complaints</a></>}>
    {current() === 'ta' ? <p className="summary">மொத்தம் <b><Count to={Math.round(d.amount)} format={rupees} /></b> இழப்பு குறித்த {n(d.complaints, 'complaint')} வழியாக {n(d.sites, 'website')}, {n(d.indicators, 'identifier')} கண்டறியப்பட்டன. இதுவரை: {n(d.confirmed, 'verified case')}, {n(d.notices, 'drafted notice')}, {n(d.monitored, 'monitored website')}.</p>
    : <p className="summary">{n(d.complaints, 'complaint')} reporting <b><Count to={Math.round(d.amount)} format={rupees} /></b> lost led to {n(d.sites, 'website')} and {n(d.indicators, 'identifier')}. So far: {n(d.confirmed, 'verified case')}, {n(d.notices, 'drafted notice')} and {n(d.monitored, 'monitored website')}.</p>}
    {scored > 0 && (flat ? <Skyline sites={sites || []} /> : <Suspense fallback={<div className="datacity" />}><DataCity sites={ranked} level={level} onFail={() => setFlat(true)} /></Suspense>)}
    {scored > 0 && <div className="legend"><div role="group" aria-label="Highlight a risk level">{LEVELS.filter(count).map(l => <button key={l} className={l.toLowerCase()} aria-pressed={level === l} onClick={() => setLevel(level === l ? null : l)}><b>{count(l)}</b>{l}</button>)}</div>
      {!flat && <small>Each building is a website you checked. Taller means riskier. Drag to turn the city, click a building to open its case.</small>}</div>}</Band>
    <div className="desk">
      <section className="card wide"><h2>Waiting for your decision</h2>
        {waiting.length ? <ul className="queue">{waiting.slice(0, 8).map((s, i) => <li key={s.id} style={{ '--i': i }}><a data-spot href={`#/websites/${s.id}`}><Level level={s.level} score={s.score} /><span><b>{s.domain}</b><small>{s.ai_type}</small></span>
          <small>{s.complaints ? `${s.complaints} complaint${s.complaints === 1 ? '' : 's'}` : 'Found by the agent'}</small><ArrowRight size={16} aria-hidden /></a></li>)}</ul> : <p className="muted">Nothing is waiting. New cases appear here when a check finishes.</p>}
        {waiting.length > 8 && <a href="#/websites">See all {waiting.length}</a>}</section>
      <section className="card"><h2>Seen in more than one complaint</h2>
        {d.repeat.length ? <table><tbody>{d.repeat.map(r => <tr key={r.type + r.value}><td className="muted">{TYPE[r.type] || r.type}</td><td className="break" translate="no">{r.value}</td><td className="num"><b className="times">{r.n}×</b></td></tr>)}</tbody></table> : <p className="muted">No identifier repeats yet.</p>}</section>
      <section className="card"><h2>Website types</h2><Bars rows={d.types} /></section>
      <section className="card full"><h2>Most common red flags</h2><Bars rows={d.top_flags} /></section>
    </div>
  </>
}
