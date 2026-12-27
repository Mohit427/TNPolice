import { useEffect, useState } from 'react'
import { api } from './api'
import Switch from './lang/Switch'
import { Problem } from './ui'

const ROLES = { analyst: 'Adds complaints and checks sites', officer: 'Decides cases and drafts notices', admin: 'Changes rules and sources' }

export function SignInForm({ onDone, focus }) {
  const [info, setInfo] = useState(null)
  const [f, set] = useState({ username: '', password: '' })
  const [error, setError] = useState(null)
  useEffect(() => { api('/public').then(setInfo).catch(setError) }, [])
  const go = async b => { setError(null); try { onDone(await api('/login', { method: 'POST', body: b })) } catch (e) { setError(e) } }
  return <form className="signform" onSubmit={e => { e.preventDefault(); go(f) }}>
    {info?.demo && <div className="demo-login"><p>Demo mode. Step in as:</p>
      {Object.entries(ROLES).map(([u, does]) => <button type="button" data-spot key={u} onClick={() => go({ username: u, password: info.demo_password })}><b>{u[0].toUpperCase() + u.slice(1)}</b><small>{does}</small></button>)}</div>}
    <label>Username<input autoFocus={focus} autoComplete="username" value={f.username} onChange={e => set({ ...f, username: e.target.value })} /></label>
    <label>Password<input type="password" autoComplete="current-password" value={f.password} onChange={e => set({ ...f, password: e.target.value })} /></label>
    <Problem error={error} />
    <button className="btn primary" disabled={!f.username || !f.password}>Sign in</button>
  </form>
}

export default function SignIn({ onDone }) {
  return <main className="signin"><Switch /><div><a className="brand" href="#/"><img src="/icon.svg" alt="" width="30" height="30" />Cyber Patrol</a><h1>Report for duty</h1></div><SignInForm onDone={onDone} focus /></main>
}
