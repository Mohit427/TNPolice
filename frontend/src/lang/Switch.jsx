import { Languages } from 'lucide-react'
import { setLang, useLang } from './index'

/** Changes the language of the whole app. It is labelled in the language it switches to. */
export default function Switch() {
  const ta = useLang() === 'ta'
  return <button type="button" className="langswitch" lang={ta ? 'en' : 'ta'} aria-label={ta ? 'Switch to English\u200b' : 'தமிழுக்கு மாற்று'} onClick={() => setLang(ta ? 'en' : 'ta')}><Languages size={17} aria-hidden />{ta ? 'English\u200b' : 'தமிழ்'}</button>
}
