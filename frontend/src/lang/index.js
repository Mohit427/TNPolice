import { useSyncExternalStore } from 'react'
import TA from './ta'

/* English and Tamil. The app is written in English. In Tamil, every piece of text on its way to the screen is looked up in ta.js,
   including labels, tooltips and the fixed messages the server sends. Text that is not in the list stays as it is, so complaints,
   web addresses and captured evidence always show in their original words.
   In ta.js, # stands for a number and {} for any words. */

const NUM = /\d+(?:,\d+)*(?:\.\d+)?/g
const norm = s => s.replace(NUM, '#').toLowerCase()
const words = new Map(), shapes = []
for (const [en, ta] of Object.entries(TA)) {
  if (en.includes('{}')) shapes.push([new RegExp(`^${norm(en).split('{}').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`, 'is'), en, ta])
  else words.set(norm(en), ta)
}
const numbers = (ta, s) => { const n = s.match(NUM) || []; let i = 0; return ta.replace(/#(\d?)/g, (_, k) => n[k ? k - 1 : i++] ?? '') }
const seen = new Map()

/** Finds the Tamil for one piece of text, or null. */
function find(s, deep = 0) {
  const known = words.get(norm(s)); if (known !== undefined) return numbers(known, s)
  if (s.length > 700 || deep > 3 || !/[a-z]/i.test(s)) return null
  for (const [, en, ta] of shapes) {
    // The words that vary keep their own numbers, so match against the text itself
    const parts = en.split('{}').map(p => p.split('#').map(q => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(?:\\d[\\d,.]*)')), m = s.match(new RegExp(`^${parts.join('(.+?)')}$`, 'is'))
    if (!m) continue
    let i = 1; const fixed = en.split('{}').length - 1, rest = m.slice(1, fixed + 1), outside = rest.reduce((a, r) => a.replace(r, ''), s)
    return numbers(ta, outside).replace(/\{(\d?)\}/g, (_, k) => { const r = rest[k ? k - 1 : i++ - 1]; return find(r, deep + 1) ?? r })
  }
  for (const [cut, glue] of [['; ', '; '], [' · ', ' · '], ['. ', '. '], [', ', ', ']]) {
    const p = s.split(cut); if (p.length < 2) continue
    const q = p.map((x, i) => find(x, deep + 1) ?? (cut === '. ' && i < p.length - 1 ? find(x + '.', deep + 1)?.replace(/\.$/, '') : null))
    if (q.some(x => x != null)) return p.map((x, i) => q[i] ?? x).join(glue)
  }
  return null
}

let lang = 'en'
try { if (localStorage.getItem('lang') === 'ta') lang = 'ta' } catch { /* storage is off: start in English */ }
const subs = new Set(), mark = () => { document.documentElement.lang = lang }
mark()
export const current = () => lang
export function setLang(l) { lang = l; mark(); try { localStorage.setItem('lang', l) } catch { /* the choice lasts until the page closes */ } subs.forEach(f => f()) }
export const useLang = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, current)

/** The text in the language on screen. */
export function tr(s) {
  if (lang === 'en' || typeof s !== 'string') return s
  let r = seen.get(s)
  if (r === undefined) { const t = s.trim(); r = t ? s.replace(t, () => find(t) ?? t) : s; if (seen.size > 5000) seen.clear(); seen.set(s, r) }
  return r
}
