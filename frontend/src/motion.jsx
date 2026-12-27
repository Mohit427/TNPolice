import { useEffect, useRef, useState } from 'react'

/* Small motion pieces, written for this app. The ideas come from the open React Bits collection (reactbits.dev). */

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Counts from the last value to the new one. The real value is always what a screen reader gets. */
export function Count({ to = 0, format = n => n.toLocaleString('en-IN') }) {
  const [n, set] = useState(() => calm() ? to : 0)
  const last = useRef(0)
  useEffect(() => {
    const from = last.current, t0 = performance.now()
    last.current = to
    if (calm() || from === to) { set(to); return }
    let id
    const step = t => { const p = Math.min(1, (t - t0) / 800); set(Math.round(from + (to - from) * (1 - (1 - p) ** 4))); if (p < 1) id = requestAnimationFrame(step) }
    id = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(id); last.current = to }
  }, [to])
  return <><span aria-hidden>{format(n)}</span><span className="sr">{format(to)}</span></>
}

const GLYPHS = 'abcdefghikmnoprstuvxyz0123456789-'
/** A web address resolves letter by letter, like the disguised addresses this app unmasks. Runs once. */
export function Decode({ text }) {
  const [shown, set] = useState(() => calm() ? text : text.replace(/[^.]/g, '-'))
  useEffect(() => {
    if (calm()) { set(text); return }
    const t0 = performance.now()
    const id = setInterval(() => {
      const done = Math.floor((performance.now() - t0) / 550 * text.length)
      set([...text].map((c, i) => i < done || c === '.' ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join(''))
      if (done >= text.length) clearInterval(id)
    }, 35)
    return () => clearInterval(id)
  }, [text])
  return <><span aria-hidden>{shown}</span><span className="sr">{text}</span></>
}

/** Torch light on anything marked data-spot: one listener for the whole page. */
export function useTorch() {
  useEffect(() => {
    const f = e => {
      const el = e.target.closest?.('[data-spot]')
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`)
      el.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    addEventListener('pointermove', f, { passive: true })
    return () => removeEventListener('pointermove', f)
  }, [])
}

/** A magnifying torch over a screenshot, for reading small print. */
export function Lens({ src, alt }) {
  const box = useRef()
  const move = e => {
    const r = box.current.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, s = box.current.style
    s.setProperty('--x', `${x}px`); s.setProperty('--y', `${y}px`); s.setProperty('--w', `${r.width * 2.2}px`)
    s.setProperty('--bx', `${95 - x * 2.2}px`); s.setProperty('--by', `${95 - y * 2.2}px`)
  }
  return <span className="lensbox" ref={box} onPointerMove={move}><img src={src} alt={alt} /><i style={{ backgroundImage: `url(${src})` }} aria-hidden /></span>
}
