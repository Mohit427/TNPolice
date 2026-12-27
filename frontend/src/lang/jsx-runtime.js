import { Fragment, jsx as make, jsxs as makeAll } from 'react/jsx-runtime'
import { current, tr } from './index'

/* React's own element maker, with one step before it: in Tamil, text and labels of page elements are translated.
   Anything a person or the AI wrote, or that was read off a website, goes in an element marked translate="no", which is left exactly as it is. */

const LABELS = ['title', 'aria-label', 'placeholder', 'alt'], ORIGINAL = new Set(['code', 'q', 'mark', 'blockquote', 'style', 'script'])
const plain = c => typeof c === 'string' || typeof c === 'number'

function translate(type, props) {
  if (current() === 'en' || typeof type !== 'string' && type !== Fragment || ORIGINAL.has(type) || props.translate === 'no') return props
  const p = { ...props }, c = p.children
  for (const k of LABELS) if (p[k]) p[k] = tr(p[k])
  // An option without a value sends its text, so keep the English as its value
  if (type === 'option' && p.value === undefined) p.value = Array.isArray(c) ? c.join('') : c
  if (typeof c === 'string') p.children = tr(c)
  else if (Array.isArray(c) && c.some(x => typeof x === 'string')) {
    // Neighbouring pieces of text make one sentence. It goes in the first place, so the elements around it keep theirs
    const out = [...c]
    for (let i = 0; i < c.length; i++) {
      if (!plain(c[i])) continue
      let j = i, s = ''; while (j < c.length && (plain(c[j]) || c[j] == null || typeof c[j] === 'boolean')) { if (plain(c[j])) s += c[j]; out[j++] = null }
      out[i] = tr(s); i = j
    }
    p.children = out
  }
  return p
}
export const jsx = (type, props, key) => make(type, translate(type, props), key)
export const jsxs = (type, props, key) => makeAll(type, translate(type, props), key)
export const jsxDEV = (type, props, key, many) => (many ? makeAll : make)(type, translate(type, props), key)
export { Fragment }
