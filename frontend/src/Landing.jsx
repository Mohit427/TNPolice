import { ArrowDown, ArrowRight, Check, Flag, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import deposit from './assets/deposit.jpg'
import { current, useLang } from './lang'
import Switch from './lang/Switch'
import { calm, Count } from './motion'
import { SignInForm } from './SignIn'

// Every address is made up. The ones with a tell are the practice scam sites that come with the app.
const SITES = [['madurai-weavers.example'], ['kovai-cycles.example'], ['nilabank-kyc.test', 'Asks for your CVV and OTP'], ['marina-books.example'], ['chettinad-kitchen.example'], ['quickrupee-loan.test', 'Wants a fee before the loan'],
  ['growfast-invest.test', 'Promises 5% profit a day'], ['nilgiri-tea.example'], ['trichy-tutors.example'], ['pm-solar-yojana.test', 'Not a government address'], ['megadeal-bazaar.test', 'Phones at 90% off'], ['ooty-homestay.example'],
  ['kanchi-silks.example'], ['easyjobs-wfh.test', 'Takes its fee in gift cards'], ['usdt-doubler.test', 'Says it doubles your crypto'], ['theni-spices.example'], ['hosur-roses.example'], ['royal-rummy365.test', 'Bets paid to a private UPI ID'],
  ['dindigul-locks.example'], ['erode-textiles.example'], ['karur-looms.example'], ['vellore-clinic.example']]
const SCAMS = SITES.filter(s => s[1]).length

/** What the torch shows on the scam page. Positions are percentages of the picture. */
const CLUES = [{ x: 25, y: 20, w: 42, t: 'Two personal UPI IDs, no company account' }, { x: 26, y: 47, w: 24, t: 'QR code pays Ravi K, not GrowFast Capital' }, { x: 24, y: 76, w: 24, t: 'Rushes you: “Offer ends today”' }]

function Xray() {
  const box = useRef()
  const [seen, setSeen] = useState(() => new Set())
  const move = e => {
    const r = box.current.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top
    box.current.style.setProperty('--x', `${x}px`); box.current.style.setProperty('--y', `${y}px`)
    const near = CLUES.map((c, i) => Math.abs(x / r.width * 100 - c.x - c.w / 2) < c.w / 2 + 4 && Math.abs(y / r.height * 100 - c.y) < 13 ? i : -1).filter(i => i >= 0)
    if (near.some(i => !seen.has(i))) setSeen(new Set([...seen, ...near]))
  }
  return <div className="xray" ref={box} onPointerMove={move} onPointerDown={move}>
    <img src={deposit} alt="Deposit page of the practice scam site growfast-invest.test" draggable="false" />
    <div className="dark" aria-hidden /><div className="lens" aria-hidden />
    {CLUES.map((c, i) => <button key={c.t} type="button" className={seen.has(i) ? 'clue on' : 'clue'} style={{ left: `${c.x}%`, top: `${c.y}%` }} onFocus={() => setSeen(new Set([...seen, i]))}>{c.t}</button>)}
    <p className="hint">{seen.size === CLUES.length ? 'All three found. The agent records them with a screenshot and its hash.' : `Move the torch over the page. ${seen.size} of ${CLUES.length} clues found`}</p>
  </div>
}

const FLAGS = [[35, 'Payment ID repeated in other cases'], [32, 'Unrealistic offers or returns'], [30, 'Domain registered 34 days ago'], [30, 'Pays into a personal UPI ID'], [28, 'Payee has no link to the business'], [12, 'No SSL certificate']]
const levelOf = s => s >= 90 ? 'Critical' : s >= 60 ? 'High' : s >= 30 ? 'Medium' : 'Low'

function Switches({ onScore }) {
  const [on, set] = useState(() => FLAGS.map(() => true))
  const score = Math.round(100 * (1 - FLAGS.reduce((a, [w], i) => on[i] ? a * (1 - w / 100) : a, 1)))
  useEffect(() => { onScore(score) }, [score])
  return <div className="glass switches"><p className={`live ${levelOf(score).toLowerCase()}`} aria-live="polite"><b><Count to={score} /></b>{levelOf(score)} risk</p>
    {FLAGS.map(([w, t], i) => <label key={t}><input type="checkbox" checked={on[i]} onChange={() => set(on.map((x, n) => n === i ? !x : x))} /><span>{t}</span><b>{w}</b></label>)}</div>
}

function Hold({ onSeal }) {
  const [done, setDone] = useState(false), [down, setDown] = useState(false)
  const t = useRef()
  const start = () => { if (done) return; setDown(true); clearTimeout(t.current); t.current = setTimeout(() => { setDone(true); setDown(false); onSeal(true) }, calm() ? 0 : 900) }
  const stop = () => { clearTimeout(t.current); setDown(false) }
  useEffect(() => () => clearTimeout(t.current), [])
  return <div className="holdbox">{done ? <><p className="sealed" role="status"><Check size={24} aria-hidden /><span><b>Confirmed as fraud</b>A draft Section 79(3)(b) notice is ready for an authorised officer to check and sign. The app never sends it.</span></p>
      <button className="btn ghost" onClick={() => { setDone(false); onSeal(false) }}><RotateCcw size={16} aria-hidden />Undo</button></>
    : <button className={down ? 'hold down' : 'hold'} onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={e => e.preventDefault()} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) start() }} onKeyUp={stop}><i aria-hidden /><span>Hold to confirm the finding</span></button>}</div>
}

const part = m => m < 720 ? 'காலை' : m < 960 ? 'பிற்பகல்' : m < 1140 ? 'மாலை' : 'இரவு'
const clock = m => current() === 'ta' ? `${part(m)} ${Math.floor((m / 60 + 11) % 12) + 1}:${String(Math.floor(m % 60)).padStart(2, '0')}` : `${Math.floor((m / 60 + 11) % 12) + 1}:${String(Math.floor(m % 60)).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`

/** Where the camera is on the real map, and what time it is there. Dragging the time moves the sun. */
function Guide({ spot, map, route, found, onTime }) {
  const [own, setOwn] = useState(null)
  const set = m => { setOwn(m); onTime(m) }
  return <aside className={spot.k > 4.45 ? 'guide away' : 'guide'} aria-label="Where you are">
    <svg viewBox="-1250 -2600 2500 5250" aria-hidden><path d={map} /><polyline points={route} /><g transform={`translate(${spot.x} ${spot.z}) rotate(${spot.turn * 57.3})`}><path className="view" d="M0 0L-330 -760L330 -760Z" /><circle r="95" /></g></svg>
    <div><b>{spot.place}</b><p>{clock(spot.minute)}{own === null && <span>, 27 Dec</span>}</p>
      {found > 0 && <p className="caught"><Flag size={15} aria-hidden />{found} of {SCAMS} scam sites caught</p>}
      <label>Move the sun<input type="range" min="300" max="1170" value={own ?? Math.round(spot.minute)} onChange={e => set(+e.target.value)} aria-valuetext={clock(own ?? spot.minute)} /></label>
      {own !== null && <button type="button" onClick={() => set(null)}><RotateCcw size={14} aria-hidden />Back to sunrise</button>}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></div>
  </aside>
}

const PARTS = ['The complaint', 'The site check', 'The score', 'The decision', 'Sign in']

/** Five dots for the five parts still to come. The light slides down the line with the scroll and fills each dot it passes. */
function Dots({ bar, at, onGo }) {
  return <nav className="dots" ref={bar} aria-label="Parts of this page"><i className="lit" aria-hidden /><i className="light" aria-hidden />
    {PARTS.map((t, i) => <button key={t} type="button" className={at > i ? 'past' : undefined} aria-current={at === i + 1 ? 'step' : undefined} aria-label={t} style={{ top: `${(i + 1) * 20}%` }} onClick={() => onGo(i + 1)}><span aria-hidden>{t}</span></button>)}</nav>
}

export default function Landing({ user, onIn }) {
  const canvas = useRef(), page = useRef(), city = useRef(null), points = useRef(81), bar = useRef()
  const [at, setAt] = useState(0) // the part in the middle of the screen
  const [found, setFound] = useState([])
  const [spot, setSpot] = useState(null), [plan, setPlan] = useState(null)
  const [away, setAway] = useState(false) // the hint leaves before it would slide under the header
  const [flat, setFlat] = useState(false)
  useEffect(() => {
    let dead = false
    const scroll = () => {
      setAway(scrollY > 24)
      // Progress runs from section to section, whatever their heights
      const y = scrollY + innerHeight / 2, s = [...page.current.querySelectorAll('.stop')], mid = s.map(e => e.offsetTop + e.offsetHeight / 2)
      let i = mid.findIndex(m => m > y)
      const x = i === 0 ? 0 : i < 0 ? s.length - 1 : i - 1 + (y - mid[i - 1]) / (mid[i] - mid[i - 1])
      bar.current.style.setProperty('--at', x / (s.length - 1)); setAt(Math.round(x))
      city.current?.scroll(x / (s.length - 1))
    }
    const point = e => { page.current?.style.setProperty('--tx', `${e.clientX}px`); page.current?.style.setProperty('--ty', `${e.clientY}px`); city.current?.point(e.clientX, e.clientY) }
    Promise.all([import('./flight'), document.fonts.load("650 60px 'Anek Latin Variable'"), document.fonts.load("650 60px 'Anek Tamil Variable'", 'தமிழ்')]).then(async ([m]) => {
      if (dead) return
      city.current = await m.buildFlight(canvas.current, { sites: SITES, calm: calm(), onFind: n => setFound(f => f.includes(n) ? f : [...f, n]), onMove: setSpot })
      if (dead) return city.current.stop()
      city.current.score(points.current)
      setPlan({ map: city.current.map, route: m.route.map(p => p.map(Math.round)).join(' ') })
      if (import.meta.env.DEV) window.__city = city.current
      scroll()
    }).catch(e => { console.error(e); setFlat(true) }) // no 3D on this computer: the page still works without it
    scroll()
    addEventListener('scroll', scroll, { passive: true }); addEventListener('resize', scroll); addEventListener('pointermove', point, { passive: true })
    return () => { dead = true; removeEventListener('scroll', scroll); removeEventListener('resize', scroll); removeEventListener('pointermove', point); city.current?.stop(); city.current = null }
  }, [])
  const lang = useLang()
  useEffect(() => { city.current?.words() }, [lang]) // the signs in the city change too
  const show = e => e.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }), go = id => show(document.getElementById(id))
  return <div className="landing" ref={page}>
    <canvas ref={canvas} className="world" aria-hidden />
    {spot && plan && !flat && <Guide spot={spot} found={found.length} {...plan} onTime={m => city.current?.time(m)} />}
    <Dots bar={bar} at={at} onGo={i => show(page.current.querySelectorAll('.stop')[i])} />
    <header className="lnav"><a className="brand" href="#/"><img src="/icon.svg" alt="" width="30" height="30" />Cyber Patrol <span lang="ta">இணைய ரோந்து</span></a>
      <div className="right"><Switch />{user ? <a className="btn torch" href="#/overview">Open the dashboard</a> : <button className="btn ghost" onClick={() => go('gate')}>Sign in</button>}</div></header>
    <main>
      <section className="stop hero"><div><h1>Every scam site has a tell.</h1>
        <p>Cyber Patrol reads the day’s cybercrime complaints, checks every website in them, and gives officers a scored case with the evidence attached.</p>
        <div className="actions"><button className="btn torch big" onClick={() => go('report')}>Fly the beat<ArrowDown size={18} aria-hidden /></button>{user ? <a className="btn ghost big" href="#/overview">Open the dashboard</a> : <button className="btn ghost big" onClick={() => go('gate')}>Go straight in</button>}</div></div>
        {!flat && <p className={away ? 'tally away' : 'tally'} aria-hidden><Flag size={18} />{found.length === SCAMS ? 'City cleared. The agent does this for every complaint.' : found.length ? `${found.length} of ${SCAMS} scam sites caught. Keep flying.` : 'You hold the torch. Catch the scam sites.'}</p>}</section>

      <section className="stop" id="report"><div><h2>Someone reports a loss</h2><p>The app reads the daily complaint file in English or Tamil and picks out every website, handle and payment ID.</p>
        <blockquote className="glass">A Telegram group <mark>@growfast_vip</mark> promised daily 5% profit. They told me to register on <mark>www.growfast-invest.test</mark> and deposit. I paid Rs 2,50,000 to <mark>ravi.trades77@ybl</mark>. Now withdrawal is blocked.</blockquote></div></section>

      <section className="stop broad"><div><h2>The agent walks the site</h2><p>It opens the page in a locked-down browser and follows the links most likely to show how the site takes money. It never fills in a form. Try it yourself:</p><Xray /></div></section>

      <section className="stop"><div><h2>Every tell raises the score</h2><p>Fixed rules set the score, never the AI. These are 6 of this site’s 16 flags. Switch one off and watch the tower over Chepauk.</p><Switches onScore={n => { points.current = n; city.current?.score(n) }} /></div></section>

      <section className="stop"><div><h2>You make the call</h2><p>The AI reads and suggests. An officer confirms or rejects, and only confirmed findings reach a notice.</p><Hold onSeal={on => city.current?.seal(on)} /></div></section>

      <section className="stop gate" id="gate"><div><h2>The city is yours to patrol.</h2><p>Inside, every website you check becomes a building in this city.</p>{user && <a className="btn torch big" href="#/overview">Open the dashboard<ArrowRight size={18} aria-hidden /></a>}</div>
        {!user && <SignInForm onDone={onIn} />}
        <footer>Built for the Tamil Nadu Police Hackathon. All complaints, people and web addresses shown here are made up and have nothing to do with the real places in the scene. Satellite picture: Copernicus Sentinel-2. Buildings and roads: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>; building heights, wall colours and most trees are estimated. The AI model runs on this computer.</footer></section>
    </main>
  </div>
}
