import '@fontsource-variable/anek-latin/wdth.css'
import '@fontsource-variable/anek-tamil'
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
import Landing from './Landing'
import { useLang } from './lang'
import Switch from './lang/Switch'
import { useTorch } from './motion'
import Network from './Network'
import Overview from './Overview'
import Settings from './Settings'
import SignIn from './SignIn'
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

function Work({ status }) {
  if (!status) return null
  const { current, done, total, ai } = status
  if (status.online) return <div className="work"><p className="calm">Online demo</p><p className="ai">Results prepared earlier on a laptop, with its local AI. New checks are switched off here.</p></div>
  return <div className={current ? 'work busy' : 'work'} aria-live="polite">
    {current ? <><p><b>{current.kind === 'complaint' ? 'Reading complaint' : 'Checking website'}</b> {Math.min(done + 1, total)} of {total}</p><p className="clip">{current.label}</p>
      <progress value={done} max={total} /></> : <p className="calm">No checks running</p>}
    <p className={ai.available ? 'ai on' : 'ai'} title={ai.reason}>{ai.available ? `Local AI: ${ai.model}` : 'Local AI off, using rules only'}</p>
  </div>
}

function Shell({ user, onOut }) {
  const [page = 'overview', id] = useHash()
  const at = page || 'overview'
  const items = NAV.filter(n => !n[3] || RANK[user.role] >= RANK[n[3]])
  const spot = items.findIndex(n => n[0] === at)
  const [note, setNote] = useState(null), [online, setOnline] = useState(false) // the public demo runs no checks, so it asks less often
  const { data: status, reload } = useData('/status', { every: online ? 15000 : 1500 })
  useEffect(() => { if (status?.online) setOnline(true) }, [status])
  const say = (text, bad) => setNote({ text, bad, key: Date.now() })
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.bad ? 9000 : 4000); return () => clearTimeout(t) }, [note])
  useEffect(() => { document.querySelector('.side [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [at])
  const can = role => RANK[user.role] >= RANK[role]
  const tick = status ? status.done + ':' + (status.current?.id ?? '') + ':' + status.waiting : ''
  const Page = { overview: Overview, complaints: Complaints, websites: id ? Case : Sites, network: Network, alerts: Alerts, settings: Settings, activity: Activity }[at] || Overview
  return <App.Provider value={{ user, can, say, status, tick, refreshStatus: reload }}>
    <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main').focus() }}>Skip to content</a>
    <nav className="side" aria-label="Main">
      <a className="brand" href="#/" title="Front page"><img src="/icon.svg" alt="" width="28" height="28" />Cyber Patrol</a>
      <ul style={{ '--at': spot }} className={spot < 0 ? '' : 'on'}>{items.map(([k, label, Icon]) => <li key={k}><a href={`#/${k}`} aria-current={at === k ? 'page' : undefined}><Icon size={18} aria-hidden /><span>{label}</span>
        {k === 'alerts' && status?.alerts > 0 && <b className="count">{status.alerts}</b>}</a></li>)}</ul>
      <Work status={status} />
      <div className="me"><span><b>{user.name}</b>{user.role}</span><button className="icon" title="Sign out" aria-label="Sign out" onClick={async () => { await api('/logout', { method: 'POST' }); onOut() }}><LogOut size={17} /></button></div>
    </nav>
    <Switch />
    <main id="main" tabIndex={-1}><Page key={at + (id || '')} id={id} /></main>
    <div className="notes" role="status">{note && <p key={note.key} className={note.bad ? 'note bad' : 'note'}>{note.text}</p>}</div>
  </App.Provider>
}

function Root() {
  const [user, setUser] = useState(undefined)
  useEffect(() => { api('/me').then(setUser).catch(() => setUser(null)); const f = () => setUser(null); addEventListener('signed-out', f); return () => removeEventListener('signed-out', f) }, [])
  const [page] = useHash()
  useTorch(); useLang() // the whole app is drawn again when the language changes
  const door = page === 'signin' || page === 'signup'
  const enter = u => { setUser(u); if (door) location.hash = '#/overview' }
  if (user === undefined) return null
  if (!page) return <Landing />
  return user && !door ? <Shell user={user} onOut={() => setUser(null)} /> : <SignIn joining={page === 'signup'} onDone={enter} />
}

createRoot(document.getElementById('root')).render(<Root />)
