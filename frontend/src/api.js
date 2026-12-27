import { useCallback, useEffect, useRef, useState } from 'react'
import { current } from './lang'

const place = () => current() === 'ta' ? 'ta-IN' : 'en-IN'

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

export async function api(path, { method = 'GET', body, file } = {}) {
  const opts = { method, headers: {} }
  if (file) {
    opts.method = 'POST'
    opts.body = new FormData()
    opts.body.append('file', file)
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  let r
  try { r = await fetch('/api' + path, opts) } catch { throw new ApiError('The app is not responding. Check that it is still running, then try again.', 0) }
  if (!r.ok) {
    const d = await r.json().catch(() => null)
    const text = Array.isArray(d?.detail) ? d.detail.map(x => `${x.loc?.at(-1)}: ${x.msg}`).join('. ') : d?.detail
    if (r.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'))
    throw new ApiError(text || `The request failed (${r.status}).`, r.status)
  }
  return r.json()
}

/** Loads data, and reloads it when `every` (ms) passes or `deps` change. Old data stays on screen while reloading. */
export function useData(path, { every, deps = [] } = {}) {
  const [state, set] = useState({ data: null, error: null })
  const live = useRef(0)
  const load = useCallback(async () => {
    const id = ++live.current
    try {
      const data = await api(path)
      if (id === live.current) set({ data, error: null })
    } catch (error) { if (id === live.current) set(s => ({ data: s.data, error })) }
  }, [path])
  useEffect(() => { set(s => ({ ...s, error: null })); load() }, [load, ...deps])
  useEffect(() => {
    if (!every) return
    const t = setInterval(() => document.hidden || load(), every)
    return () => clearInterval(t)
  }, [every, load])
  return { ...state, reload: load }
}

export const when = s => s ? new Date(s).toLocaleString(place(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) : ''
export const day = s => s ? new Date(s).toLocaleDateString(place(), { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const rupees = n => n == null ? '' : '₹' + Number(n).toLocaleString('en-IN')
/** Type name for use inside a sentence: keeps acronyms and brand names in capitals. */
export const inline = k => (TYPE[k] || k).replace(/^(Web|Domain|Social|Email|Phone|Bank|Crypto|App|Transaction|Name|Certificate|Redirect|Payment)/, w => w.toLowerCase())
export const TYPE = {
  url: 'Web address', domain: 'Domain', social_url: 'Social link', instagram: 'Instagram', facebook: 'Facebook', telegram: 'Telegram', whatsapp: 'WhatsApp',
  whatsapp_link: 'WhatsApp link', x: 'X', email: 'Email', phone: 'Phone', upi: 'UPI ID', bank_account: 'Bank account', ifsc: 'IFSC', crypto: 'Crypto wallet', apk: 'App file',
  ip: 'IP address', transaction_ref: 'Transaction ref', app_name: 'App name', other: 'Other', threads: 'Threads', nameserver: 'Name server', certificate: 'Certificate',
  redirect: 'Redirect', payment_domain: 'Payment page', payment_link: 'Payment link',
}
