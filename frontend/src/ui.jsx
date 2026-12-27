import { AlertCircle, Loader2 } from 'lucide-react'
import { createContext, useContext, useState } from 'react'
import { Count } from './motion'

export const App = createContext(null)
export const useApp = () => useContext(App)

export const Level = ({ level, score }) => level
  ? <span className={`level ${level.toLowerCase()}`}>{score != null && level !== 'Unclear' && <b>{Math.round(score)}</b>}{level}</span>
  : <span className="level none">Not scored</span>

/** Night header at the top of every page. */
export const Band = ({ title, actions, children, className = '' }) => <div className={`band ${className}`}><header className="page"><h1>{title}</h1>{actions && <div className="actions">{actions}</div>}</header>{children}</div>

/** The score on its 0 to 100 scale, with the points where the level changes. */
export const Score = ({ level, score }) => <div className={`score ${level.toLowerCase()}`}>
  {level === 'Unclear' ? <p><b className="word">Risk unclear</b>The site could not be read, so this is not a sign that it is safe.</p> : <>
    <p><b><Count to={Math.round(score)} /></b><span>{level} risk<small>weighted score out of 100</small></span></p>
    <div className="scale" aria-hidden><i style={{ width: `${score}%` }} />{[30, 60, 90].map(x => <u key={x} style={{ left: `${x}%` }}>{x}</u>)}</div></>}</div>

export const Verdict = ({ v }) => <span className={`verdict v-${v.split(' ')[0].toLowerCase()}`}>{v === 'Requires Further Examination' ? 'Needs examination' : v}</span>

export const Problem = ({ error, retry }) => error && (
  <p className="problem" role="alert"><AlertCircle size={17} aria-hidden />{error.message}{retry && <button className="link" onClick={retry}>Try again</button>}</p>)

export const Loading = ({ rows = 6 }) => <div className="skeleton" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>

export function Button({ children, onClick, kind = '', icon: Icon, disabled, ...rest }) {
  const [busy, setBusy] = useState(false)
  const run = async e => {
    if (!onClick) return
    const r = onClick(e)
    if (r?.then) { setBusy(true); try { await r } finally { setBusy(false) } }
  }
  return <button type="button" className={`btn ${kind}`} onClick={run} disabled={disabled || busy} {...rest}>
    {busy ? <Loader2 size={16} className="spin" aria-hidden /> : Icon && <Icon size={16} aria-hidden />}{children}</button>
}

/** Runs an action, shows its error or its success line, and returns whether it worked. */
export function useAction() {
  const { say } = useApp()
  return async (work, done) => {
    try { const r = await work(); if (done) say(done); return r ?? true }
    catch (e) { say(e.message, true); return false }
  }
}

export function Bars({ rows, onPick }) {
  const max = Math.max(1, ...rows.map(r => r.n))
  return <ul className="bars">{rows.map(r => <li key={r.name}>
    <span>{r.label || r.name}</span><b>{r.n}</b><i><i style={{ width: `${Math.max(2, r.n / max * 100)}%` }} /></i></li>)}</ul>
}

export const Facts = ({ rows }) => <dl className="facts">{rows.filter(r => r).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="muted">Not available</span>}</dd></div>)}</dl>
