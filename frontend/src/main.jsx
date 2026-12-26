import '@fontsource-variable/public-sans'
import '@fontsource/noto-sans-tamil/400.css'
import '@fontsource/noto-sans-tamil/600.css'
import { Bell, FileText, Globe, LayoutDashboard, LogOut, ScrollText, Settings as Cog, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api, useData } from './api'
import Case from './Case'
import { Activity, Alerts } from './Alerts'
import Complaints from './Complaints'
import Network from './Network'
import Overview from './Overview'
import Settings from './Settings'
import Sites from './Sites'
import { App, Problem } from './ui'
import './style.css'

const NAV = [['overview', 'Overview', LayoutDashboard], ['complaints', 'Complaints', FileText], ['websites', 'Websites', Globe], ['network', 'Network', Share2],
  ['alerts', 'Alerts', Bell], ['settings', 'Settings', Cog], ['activity', 'Activity log', ScrollText, 'officer']]
const RANK = { analyst: 1, officer: 2, admin: 3 }

function useHash() {
  const [h, set] = useState(location.hash.slice(2))
  useEffect(() => { const f = () => { set(location.hash.slice(2)); window.scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return h.split('/')
}

function SignIn({ onDone }) {
  const [info, setInfo] = useState(null)
  const [f, set] = useState({ username: '', password: '' })
  const [error, setError] = useState(null)
  useEffect(() => { api('/public').then(setInfo).catch(setError) }, [])
  const go = async (b) => { setError(null); try { onDone(await api('/login', { method: 'POST', body: b })) } catch (e) { setError(e) } }
  return <main className="signin">
    <form onSubmit={e => { e.preventDefault(); go(f) }}>
      <h1>Cyber Patrol</h1>
      <p>Turns daily cybercrime complaints into checked, scored website cases for officers to decide on.</p>
      <label>Username<input autoFocus autoComplete="username" value={f.username} onChange={e => set({ ...f, username: e.target.value })} /></label>
      <label>Password<input type="password" autoComplete="current-password" value={f.password} onChange={e => set({ ...f, password: e.target.value })} /></label>
      <Problem error={error} />
      <button className="btn primary" disabled={!f.username || !f.password}>Sign in</button>
      {info?.demo && <div className="demo-login"><p>Demo mode. Open the app as:</p>
        {['analyst', 'officer', 'admin'].map(u => <button type="button" className="btn" key={u} onClick={() => go({ username: u, password: info.demo_password })}>{u[0].toUpperCase() + u.slice(1)}</button>)}</div>}
    </form>
  </main>
}

function Work({ status }) {
  if (!status) return null
  const { current, done, total, ai } = status
  return <div className="work" aria-live="polite">
    {current ? <><p><b>{current.kind === 'complaint' ? 'Reading complaint' : 'Checking website'}</b> {Math.min(done + 1, total)} of {total}</p><p className="clip">{current.label}</p>
      <progress value={done} max={total} /></> : <p>No checks running</p>}
    <p className={ai.available ? 'ai on' : 'ai'} title={ai.reason}>{ai.available ? `Local AI: ${ai.model}` : 'Local AI off, using rules only'}</p>
  </div>
}

function Shell({ user, onOut }) {
  const [page = 'overview', id] = useHash()
  const at = page || 'overview'
  const [note, setNote] = useState(null)
  const { data: status, reload } = useData('/status', { every: 1500 })
  const say = (text, bad) => setNote({ text, bad, key: Date.now() })
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.bad ? 9000 : 4000); return () => clearTimeout(t) }, [note])
  const can = role => RANK[user.role] >= RANK[role]
  const tick = status ? status.done + ':' + (status.current?.id ?? '') + ':' + status.waiting : ''
  const Page = { overview: Overview, complaints: Complaints, websites: id ? Case : Sites, network: Network, alerts: Alerts, settings: Settings, activity: Activity }[at] || Overview
  return <App.Provider value={{ user, can, say, status, tick, refreshStatus: reload }}>
    <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main').focus() }}>Skip to content</a>
    <nav className="side" aria-label="Main">
      <a className="brand" href="#/overview"><img src="/icon.svg" alt="" width="26" height="26" />Cyber Patrol</a>
      <ul>{NAV.filter(n => !n[3] || can(n[3])).map(([k, label, Icon]) => <li key={k}><a href={`#/${k}`} aria-current={at === k ? 'page' : undefined}><Icon size={18} aria-hidden /><span>{label}</span>
        {k === 'alerts' && status?.alerts > 0 && <b className="count">{status.alerts}</b>}</a></li>)}</ul>
      <Work status={status} />
      <div className="me"><span><b>{user.name}</b>{user.role}</span><button className="icon" title="Sign out" aria-label="Sign out" onClick={async () => { await api('/logout', { method: 'POST' }); onOut() }}><LogOut size={17} /></button></div>
    </nav>
    <main id="main" tabIndex={-1}><Page key={at + (id || '')} id={id} /></main>
    <div className="notes" role="status">{note && <p key={note.key} className={note.bad ? 'note bad' : 'note'}>{note.text}</p>}</div>
  </App.Provider>
}

function Root() {
  const [user, setUser] = useState(undefined)
  useEffect(() => { api('/me').then(setUser).catch(() => setUser(null)); const f = () => setUser(null); addEventListener('signed-out', f); return () => removeEventListener('signed-out', f) }, [])
  if (user === undefined) return null
  return user ? <Shell user={user} onOut={() => setUser(null)} /> : <SignIn onDone={setUser} />
}

createRoot(document.getElementById('root')).render(<Root />)
