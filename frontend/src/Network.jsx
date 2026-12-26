import { useMemo, useState } from 'react'
import { inline, TYPE, useData } from './api'
import { Loading, Problem, useApp } from './ui'

const DIRECT = { redirect: 'Redirects to', payment_domain: 'Takes payment on' }

/** Websites on the left, what they share on the right, each side ordered so that connected rows sit close together. */
function arrange(c) {
  const names = new Map(c.nodes.map(n => [n.id, n.label]))
  const sites = c.nodes.filter(n => n.kind === 'domain'), shared = c.nodes.filter(n => n.kind !== 'domain').map(n => ({ ...n })), links = []
  c.links.forEach((l, i) => {
    if (!DIRECT[l.kind]) return links.push(l)
    const id = `direct${i}`
    shared.push({ id, kind: l.kind, label: names.get(l.target) })
    links.push({ ...l, target: id }, { source: l.target, target: id, kind: l.kind })
  })
  const order = (a, b, key, other) => {
    const pos = new Map(b.map((n, i) => [n.id, i / b.length]))
    const mean = n => { const x = links.filter(l => l[key] === n.id).map(l => pos.get(l[other])); return x.reduce((s, v) => s + v, 0) / (x.length || 1) }
    const m = new Map(a.map(n => [n.id, mean(n)]))
    a.sort((p, q) => m.get(p.id) - m.get(q.id))
  }
  for (let i = 0; i < 6; i++) { order(shared, sites, 'target', 'source'); order(sites, shared, 'source', 'target') }
  return { sites, shared, links }
}

function Cluster({ c, n }) {
  const { sites, shared, links } = useMemo(() => arrange(c), [c])
  const [hot, setHot] = useState(null)
  const ROW = 52, W = 960, H = Math.max(sites.length, shared.length) * ROW + 24, L = 300, R = 620
  const y = (list, i) => 12 + (H - 24) / list.length * (i + .5)
  const at = new Map([...sites.map((s, i) => [s.id, [L, y(sites, i)]]), ...shared.map((s, i) => [s.id, [R, y(shared, i)]])])
  const on = new Set(hot ? [hot, ...links.filter(l => l.source === hot || l.target === hot).flatMap(l => [l.source, l.target])] : [])
  const kinds = [...new Set(c.links.map(l => l.kind))]
  const cut = (s, k) => k === 'certificate' ? s.slice(0, 14) + '…' : s.length > 34 ? s.slice(0, 32) + '…' : s
  const hover = id => ({ onMouseEnter: () => setHot(id), onMouseLeave: () => setHot(null), onFocus: () => setHot(id), onBlur: () => setHot(null) })
  return <section><h2>Cluster {n}: {c.domains} websites</h2><p className="muted">Connected by {kinds.map(inline).join(', ')}.</p>
    <div className="scroll"><svg className={hot ? 'net focus' : 'net'} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Cluster ${n}`}>
      {links.map((l, i) => { const [a, b] = at.get(l.source), [p, q] = at.get(l.target); return <path key={i} className={hot && (l.source === hot || l.target === hot) ? 'on' : ''} d={`M${a + 12},${b} C${a + 150},${b} ${p - 150},${q} ${p - 10},${q}`} /> })}
      {sites.map(s => { const [x, v] = at.get(s.id); const g = <g className={`node site ${(s.level || 'none').toLowerCase()} ${on.has(s.id) ? 'on' : ''}`} transform={`translate(${x},${v})`} {...hover(s.id)}><title>{s.level ? `${s.level} risk` : 'Not checked yet'}</title><rect x={-L} y={-ROW / 2} width={L + 14} height={ROW} fill="transparent" /><circle r="9" /><text x="-18" y="5">{cut(s.label)}</text></g>
        return s.site_id ? <a key={s.id} href={`#/websites/${s.site_id}`} aria-label={`${s.label}, ${s.level || 'not scored'}`}>{g}</a> : <g key={s.id}>{g}</g> })}
      {shared.map(s => { const [x, v] = at.get(s.id); return <g key={s.id} className={`node ident ${on.has(s.id) ? 'on' : ''}`} transform={`translate(${x},${v})`} {...hover(s.id)}><rect x="-14" y={-ROW / 2} width={W - R + 14} height={ROW} style={{ fill: 'transparent' }} /><rect x="-7" y="-7" width="14" height="14" rx="2" /><text x="18" y="-1">{cut(s.label, s.kind)}</text><text className="k" x="18" y="15">{DIRECT[s.kind] || TYPE[s.kind] || s.kind}</text></g> })}
    </svg></div></section>
}

export default function Network() {
  const { tick } = useApp()
  const { data, error, reload } = useData('/network', { deps: [tick] })
  return <><header className="page"><h1>Network</h1></header>
    <p className="lead">Websites that share a server, payment account, contact or payment page may be run by the same people. Websites are on the left, coloured by risk. What they share is on the right. Point at a row to follow its links.</p>
    {!data ? error ? <Problem error={error} retry={reload} /> : <Loading /> : data.clusters.length ? data.clusters.map((c, i) => <Cluster key={i} c={c} n={i + 1} />) : <p className="muted">No links yet. Clusters appear once two checked websites share something.</p>}</>
}
