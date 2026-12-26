import { api, useData, when } from './api'
import { Button, Level, Loading, Problem, useAction, useApp } from './ui'

export function Alerts() {
  const { tick, refreshStatus } = useApp()
  const { data, error, reload } = useData('/alerts', { deps: [tick] })
  const act = useAction()
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const seen = id => act(() => api(`/alerts/${id}/seen`, { method: 'POST' })).then(() => { reload(); refreshStatus() })
  const fresh = data.items.filter(a => !a.ack_at), old = data.items.filter(a => a.ack_at)
  const List = ({ items }) => <ul className="alerts">{items.map(a => <li key={a.id}><span className={`sev ${a.severity}`}>{a.kind}</span><p><a href={`#/websites/${a.site_id}`}>{a.domain}</a>: {a.message}</p><time>{when(a.created_at)}</time>{!a.ack_at && <Button onClick={() => seen(a.id)}>Mark seen</Button>}</li>)}</ul>
  return <><header className="page"><h1>Alerts</h1><div className="actions"><a className="btn" href="/api/export/alerts.csv">Export CSV</a><a className="btn" href="/api/export/alerts.xlsx">Export XLSX</a></div></header>
    <section><h2>New changes</h2>{fresh.length ? <List items={fresh} /> : <p className="muted">No new changes on the websites being monitored.</p>}</section>
    <section><h2>Websites being monitored</h2><p className="muted">Each one is checked again every {data.hours} hours while the app is running.</p>{data.monitored.length ? <table><tbody>{data.monitored.map(m => <tr key={m.id}><td><a href={`#/websites/${m.id}`}>{m.domain}</a></td><td><Level level={m.level} /></td><td>{m.availability === 'OK' ? 'Online' : m.availability}</td><td className="muted">Checked {when(m.last_checked)}</td></tr>)}</tbody></table> : <p className="muted">None yet. Open a website and choose Monitor.</p>}</section>
    {old.length > 0 && <section><h2>Seen</h2><List items={old} /></section>}</>
}

export function Activity() {
  const { data, error, reload } = useData('/audit')
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />
  return <><header className="page"><h1>Activity log</h1></header>
    <p className={data.check.ok ? 'ok' : 'problem'}>{data.check.ok ? `The log is intact. All ${data.check.entries} entries link to the one before.` : `Entry ${data.check.broken_at} was changed after it was written.`}</p>
    <div className="scroll"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Item</th><th>Detail</th></tr></thead><tbody>{data.items.map(a => <tr key={a.id}><td className="nowrap">{when(a.at)}</td><td>{a.username}</td><td>{a.action}</td><td className="break">{a.target}</td><td className="break">{a.detail}</td></tr>)}</tbody></table></div></>
}
