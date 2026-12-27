import { ArrowRight } from 'lucide-react'
import { api, useData, when } from './api'
import { Band, Button, Level, Loading, Problem, useAction, useApp } from './ui'

const swap = a => a.message.includes(' changed from ') && a.before && a.after

// Kept outside the page, so a refresh updates the rows and does not play their entry again
const List = ({ items, seen }) => <ul className="alerts">{items.map((a, i) => <li key={a.id} data-spot style={{ '--i': i }}><span className={`sev ${a.severity}`}>{a.kind}</span><div><p><a href={`#/websites/${a.site_id}`}>{a.domain}</a> {!swap(a) && a.message}</p>{swap(a) && <p className="swap"><del>{a.before}</del><ArrowRight size={15} aria-label="changed to" /><ins>{a.after}</ins></p>}</div><time>{when(a.created_at)}</time>{!a.ack_at && <Button onClick={() => seen(a.id)}>Mark seen</Button>}</li>)}</ul>

export function Alerts() {
  const { tick, refreshStatus } = useApp()
  const { data, error, reload } = useData('/alerts', { deps: [tick] })
  const act = useAction()
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />
  const seen = id => act(() => api(`/alerts/${id}/seen`, { method: 'POST' })).then(() => { reload(); refreshStatus() })
  const fresh = data.items.filter(a => !a.ack_at), old = data.items.filter(a => a.ack_at)
  return <><Band title="Alerts" actions={<><a className="btn" href="/api/export/alerts.csv">Export CSV</a><a className="btn" href="/api/export/alerts.xlsx">Export XLSX</a></>}><p className="lead">{fresh.length ? `${fresh.length} change${fresh.length === 1 ? '' : 's'} on watched websites since you last looked.` : 'All quiet. Nothing has changed on the websites being watched.'}</p></Band>
    <section><h2>New changes</h2>{fresh.length ? <List items={fresh} seen={seen} /> : <p className="muted">No new changes on the websites being monitored.</p>}</section>
    <section><h2>Websites being monitored</h2><p className="muted">Each one is checked again every {data.hours} hours while the app is running.</p>{data.monitored.length ? <table><tbody>{data.monitored.map(m => <tr key={m.id}><td><a href={`#/websites/${m.id}`}>{m.domain}</a></td><td><Level level={m.level} /></td><td>{m.availability === 'OK' ? 'Online' : m.availability}</td><td className="muted">Checked {when(m.last_checked)}</td></tr>)}</tbody></table> : <p className="muted">None yet. Open a website and choose Monitor.</p>}</section>
    {old.length > 0 && <section><h2>Seen</h2><List items={old} seen={seen} /></section>}</>
}

export function Activity() {
  const { data, error, reload } = useData('/audit')
  if (!data) return error ? <Problem error={error} retry={reload} /> : <Loading />
  return <><Band title="Activity log"><p className="lead">Every action in the app, in order. Each entry is locked to the one before it.</p></Band>
    <p className={data.check.ok ? 'ok' : 'problem'}>{data.check.ok ? `The log is intact. All ${data.check.entries} entries link to the one before.` : `Entry ${data.check.broken_at} was changed after it was written.`}</p>
    <div className="scroll sheet"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Item</th><th>Detail</th></tr></thead><tbody>{data.items.map(a => <tr key={a.id}><td className="nowrap">{when(a.at)}</td><td>{a.username}</td><td>{a.action}</td><td className="break">{a.target}</td><td className="break" translate={/^(Review|Domain set)/.test(a.action) ? 'no' : undefined}>{a.detail}</td></tr>)}</tbody></table></div></>
}
