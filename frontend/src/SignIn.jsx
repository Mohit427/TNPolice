import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import Switch from './lang/Switch'
import { Problem } from './ui'

const ROLES = { analyst: 'Adds complaints and checks sites', officer: 'Decides cases and drafts notices', admin: 'Changes rules and sources' }

function LogIn({ info, start, ready, onDone }) {
  const [f, set] = useState({ username: start, password: '' })
  const [error, setError] = useState(null), [busy, setBusy] = useState(false)
  const go = async e => { e.preventDefault(); setError(null); setBusy(true); try { await ready; onDone(await api('/login', { method: 'POST', body: f })) } catch (x) { setError(x); setBusy(false) } }
  return <form onSubmit={go}>
    <label>Username<input autoFocus={!start} autoComplete="username" value={f.username} onChange={e => set({ ...f, username: e.target.value })} /></label>
    <label>Password<input autoFocus={!!start} type="password" autoComplete="current-password" value={f.password} onChange={e => set({ ...f, password: e.target.value })} /></label>
    <Problem error={error} />
    <button className="btn primary" disabled={busy || !f.username || !f.password}>Log in</button>
    {info?.demo && <div className="demo-login"><p>Demo mode. Choose a practice account to fill in its details, then log in.</p>
      {Object.entries(ROLES).map(([u, does]) => <button type="button" data-spot key={u} aria-pressed={f.username === u} onClick={() => set({ username: u, password: info.demo_password })}><b>{u[0].toUpperCase() + u.slice(1)}</b><small>{does}</small></button>)}</div>}
  </form>
}

function SignUp({ info, onMade }) {
  const [f, set] = useState({ name: '', username: '', password: '', again: '' })
  const [error, setError] = useState(null), [busy, setBusy] = useState(false)
  const put = k => e => set({ ...f, [k]: e.target.value }), differ = f.again && f.again !== f.password
  const go = async e => { e.preventDefault(); setError(null); setBusy(true); const { again, ...body } = f; try { onMade(await api('/signup', { method: 'POST', body })) } catch (x) { setError(x); setBusy(false) } }
  return <form onSubmit={go}>
    <label>Full name<input autoFocus autoComplete="name" value={f.name} onChange={put('name')} /></label>
    <label>Username<input autoComplete="username" value={f.username} onChange={put('username')} /></label>
    <label>Password<input type="password" autoComplete="new-password" aria-describedby="pwhint" value={f.password} onChange={put('password')} /><small id="pwhint">At least 8 characters.</small></label>
    <label>Password again<input type="password" autoComplete="new-password" aria-invalid={!!differ} value={f.again} onChange={put('again')} /></label>
    {differ && <p className="problem" role="alert">The two passwords are different.</p>}
    <Problem error={error} />
    <button className="btn primary" disabled={busy || !f.name || !f.username || !f.password || f.again !== f.password}>Create account</button>
    <p className="muted">{info && !info.demo ? 'New accounts start as Analyst, after an administrator approves them.' : 'New accounts start as Analyst. An administrator can change the role in Settings.'}</p>
  </form>
}

/** The only way into the dashboard. Opening this page ends any earlier session, so a name and password are always needed. */
export default function SignIn({ joining, onDone }) {
  const [info, setInfo] = useState(null), [error, setError] = useState(null), [made, setMade] = useState(null)
  const ready = useRef(null)
  useEffect(() => { ready.current = api('/logout', { method: 'POST' }).catch(() => {}); api('/public').then(setInfo).catch(setError) }, [])
  const pick = up => { location.hash = up ? '#/signup' : '#/signin' }
  return <main className="signin"><Switch /><div><a className="brand" href="#/"><img src="/icon.svg" alt="" width="30" height="30" />Cyber Patrol</a><h1>Report for duty</h1></div>
    <div className="signform">
      <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={!joining} onClick={() => pick(false)}>Log in</button><button type="button" role="tab" aria-selected={!!joining} onClick={() => { setMade(null); pick(true) }}>Sign up</button></div>
      <Problem error={error} />
      {info?.online && <p className="muted">Online demo. Everyone shares it, so use a made-up name and no real case details. It resets itself after a quiet spell.</p>}
      {made && !joining && <p className="ok" role="status">{made.approved ? 'Account created. Log in with your new password.' : 'Account created. An administrator must approve it before you can log in.'}</p>}
      {joining ? <SignUp info={info} onMade={u => { setMade(u); pick(false) }} /> : <LogIn key={made?.username} info={info} start={made?.username || ''} ready={ready.current} onDone={onDone} />}
    </div></main>
}
