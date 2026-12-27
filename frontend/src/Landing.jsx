import { ArrowDown, ArrowRight, Check, FileText, Flag } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import deposit from './assets/deposit.jpg'
import { calm } from './motion'
import { SignInForm } from './SignIn'

// Every address is made up. The ones with a tell are the practice scam sites that come with the app.
const STREET = ['madurai-weavers.example', 'kovai-cycles.example', ['nilabank-kyc.test', 'Asks for your CVV and OTP'], 'marina-books.example', 'nilgiri-tea.example',
  'chettinad-kitchen.example', 'salem-steelworks.example', 'trichy-tutors.example', ['quickrupee-loan.test', 'Wants a fee before the loan'],
  ['growfast-invest.test', 'Promises 5% profit a day'], 'thanjavur-arts.example', 'greenleaf-books.example', 'erode-textiles.example',
  'pongal-pottery.example', 'vellore-clinic.example', ['pm-solar-yojana.test', 'Not a government address'], 'karur-looms.example', 'hosur-roses.example',
  'ooty-homestay.example', ['megadeal-bazaar.test', 'Phones at 90% off'], 'dindigul-locks.example', 'nellai-halwa.example',
  ['easyjobs-wfh.test', 'Takes its fee in gift cards'], 'kanchi-silks.example', 'tuticorin-salt.example', 'cuddalore-boats.example', ['usdt-doubler.test', 'Says it doubles your crypto'],
  'yercaud-coffee.example', 'sivakasi-print.example', ['growfast-invest.example', 'Copy of another scam site'], 'theni-spices.example',
  'ambur-leather.example', 'rameswaram-ferries.example', ['royal-rummy365.test', 'Bets paid to a private UPI ID'], 'namakkal-farms.example', 'pollachi-coir.example']

function Street({ lit, found, refs }) {
  return <ul className={lit ? 'street lit' : 'street'} aria-hidden>{STREET.map((s, i) => Array.isArray(s)
    ? <li key={i} className={found.has(i) ? 'bad found' : 'bad'} ref={lit ? el => { refs.current[i] = el } : undefined}>{s[0]}<em>{s[1]}</em></li>
    : <li key={i}>{s}</li>)}</ul>
}

function Beat() {
  const box = useRef(), refs = useRef({}), held = useRef(false)
  const [found, setFound] = useState(() => new Set())
  const [total, setTotal] = useState(0)
  useEffect(() => {
    const el = box.current
    // Small screens cut the street short, so count only the scam sites that fit
    const count = () => setTotal(Object.values(refs.current).filter(n => n && n.offsetTop + n.offsetHeight <= n.parentElement.clientHeight).length)
    count()
    document.fonts.ready.then(count)
    addEventListener('resize', count)
    const put = (x, y) => { el.style.setProperty('--x', `${x}px`); el.style.setProperty('--y', `${y}px`) }
    const move = e => {
      held.current = true
      const r = el.getBoundingClientRect()
      put(e.clientX - r.left, e.clientY - r.top)
      const hit = Object.entries(refs.current).filter(([, n]) => { const b = n?.getBoundingClientRect(); return b && Math.abs(e.clientX - (b.left + b.right) / 2) < b.width / 2 + 24 && Math.abs(e.clientY - (b.top + b.bottom) / 2) < 44 }).map(([i]) => +i)
      if (hit.length) setFound(f => hit.every(i => f.has(i)) ? f : new Set([...f, ...hit]))
    }
    // Until someone takes the torch, it walks the street on its own
    let id
    const walk = t => {
      if (held.current) return
      put(el.clientWidth * (.5 + .4 * Math.sin(t / 3100)), el.clientHeight * (.36 + .26 * Math.sin(t / 1900)))
      id = requestAnimationFrame(walk)
    }
    if (calm()) put(el.clientWidth * .62, el.clientHeight * .3); else id = requestAnimationFrame(walk)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', move)
    return () => { cancelAnimationFrame(id); removeEventListener('resize', count); el.removeEventListener('pointermove', move); el.removeEventListener('pointerdown', move) }
  }, [])
  const all = total > 0 && found.size >= total
  return <div className="beat" ref={box}>
    <Street found={found} refs={refs} /><div className="beam" aria-hidden /><Street lit found={found} refs={refs} />
    <p className="tally" aria-hidden><Flag size={18} />{all ? 'Street cleared. The agent does this for every complaint.' : found.size ? `${found.size} of ${total} scam sites found` : `${total} scam sites are hiding here. Move your torch.`}</p>
  </div>
}

const FLAGS = [[35, 'Payment ID repeated in other cases'], [32, 'Unrealistic offers or returns'], [30, 'Domain registered 34 days ago'], [30, 'Pays into a personal UPI ID'], [12, 'No SSL certificate']]
const score = Math.round(100 * (1 - FLAGS.reduce((a, [w]) => a * (1 - w / 100), 1)))

export default function Landing({ user, onIn }) {
  return <div className="landing">
    <header className="lnav"><a className="brand" href="#/"><img src="/icon.svg" alt="" width="30" height="30" />Cyber Patrol <span lang="ta">இணைய ரோந்து</span></a>
      {user ? <a className="btn torch" href="#/overview">Open the dashboard</a> : <a className="btn ghost" href="#/signin">Sign in</a>}</header>
    <main>
      <section className="hero"><Beat />
        <div className="pitch"><h1>Every scam site has a tell.</h1>
          <div><p>Cyber Patrol reads the day’s cybercrime complaints, checks every website in them, and gives officers a scored case with the evidence attached.</p>
            <div className="actions"><a className="btn torch big" href={user ? '#/overview' : '#/signin'}>{user ? 'Open the dashboard' : 'Start your patrol'}<ArrowRight size={18} aria-hidden /></a>
              <button className="btn ghost big" onClick={() => document.getElementById('route').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' })}>Follow one complaint<ArrowDown size={18} aria-hidden /></button></div></div></div>
      </section>

      <section className="route" id="route"><h2>One complaint, from report to notice</h2>
        <ol>
          <li><div><h3>Someone reports a loss</h3><p>The app reads the daily complaint file in English or Tamil and picks out every website, handle and payment ID.</p></div>
            <blockquote>A Telegram group <mark>@growfast_vip</mark> promised daily 5% profit. They told me to register on <mark>www.growfast-invest.test</mark> and deposit. I paid Rs 2,50,000 to <mark>ravi.trades77@ybl</mark>. Now withdrawal is blocked.</blockquote></li>
          <li><div><h3>The agent walks the site</h3><p>It opens the page in a locked-down browser, decides what evidence is still missing, and follows the link most likely to show it. It never fills in a form.</p></div>
            <figure className="shot"><figcaption>growfast-invest.test/deposit</figcaption><img src={deposit} alt="Deposit page of the practice scam site, showing a QR code and a personal UPI ID" loading="lazy" /></figure></li>
          <li><div><h3>Every tell adds to the score</h3><p>Fixed rules set the score, and each point comes with its reason. These five of the site’s 16 flags already take it to {score} out of 100.</p></div>
            <ul className="tells">{FLAGS.map(([w, t]) => <li key={t}><b>{w}</b><span>{t}<i style={{ width: `${w / 35 * 100}%` }} /></span></li>)}</ul></li>
          <li><div><h3>An officer decides</h3><p>The app only suggests. An officer confirms or rejects each flag, and the score follows the decision.</p></div>
            <p className="stamp"><Check size={26} aria-hidden /><span><b>Confirmed</b>Fake investment/trading website</span></p></li>
          <li><div><h3>The notice is drafted</h3><p>Confirmed findings go into a draft Section 79(3)(b) notice for an authorised officer to check and sign. The app never sends one itself.</p></div>
            <p className="stamp paper"><FileText size={26} aria-hidden /><span><b>Draft notice</b>DOCX and PDF, with the evidence files and their hashes</span></p></li>
        </ol></section>

      <section className="oath"><p>Rules set the score.</p><p>AI reads and suggests.</p><p>Officers decide.</p><small>The AI model runs on this computer. Complaints are not sent to any outside AI service.</small></section>

      {!user && <section className="gate"><h2>Ready for duty?</h2><SignInForm onDone={onIn} /></section>}
    </main>
    <footer>Built for the Tamil Nadu Police Hackathon. All complaints, people and addresses shown here are made up.</footer>
  </div>
}
