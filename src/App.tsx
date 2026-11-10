import { useEffect, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { SpeechFeedback, TaskAnnouncements } from './components/UI'
import { Device, MyMemories, Support, TrustedConnection, Welcome } from './pages/Pages'
import { FourZoneHome } from './pages/FourZoneHome'
import { Feedback } from './pages/Feedback'
import { SpeechProvider } from './hooks/useSpeech'
import { useVoiceNote } from './hooks/useVoiceNote'
import { DeviceProvider } from './hooks/useDeviceFinder'
import { TaskProvider, useTasks } from './state/Tasks'
import { AssistanceProvider } from './state/Assistance'
import { LanguageProvider, useI18n } from './i18n'

function Content() {
  const location = useLocation(), previous = useRef(''), note = useVoiceNote()
  const { notice } = useTasks(), { t } = useI18n()
  const [noticeId,setNoticeId] = useState<string>()
  useEffect(() => {
    setNoticeId(notice?.id)
    const timer = setTimeout(() => setNoticeId(undefined), 4000)
    return () => clearTimeout(timer)
  }, [notice?.id])
  useEffect(() => {
    const from = previous.current
    previous.current = location.pathname + location.search
    if (from.startsWith('/feedback') && location.pathname !== '/feedback') note.stop()
    window.scrollTo(0, 0)
    if (from === previous.current) return
    const frame = requestAnimationFrame(() => {
      const trigger = Array.from(document.querySelectorAll<HTMLAnchorElement>('.pad-grid a')).find(link =>
        location.pathname === '/home' ? link.pathname === from.split('?')[0] : link.pathname + link.search === from)
      if (trigger && (location.pathname === '/home' || (!location.search && from.includes('?')))) trigger.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [location.pathname, location.search, note.stop])
  return <div className="app-shell pad-shell">
    <Routes>
      <Route path="/" element={<Navigate to="/home" replace/>}/>
      <Route path="/home" element={<FourZoneHome note={note}/>}/>
      <Route path="/welcome" element={<Welcome/>}/>
      <Route path="/device" element={<Device/>}/>
      <Route path="/support" element={<Support/>}/>
      <Route path="/trusted" element={<TrustedConnection/>}/>
      <Route path="/memories" element={<MyMemories/>}/>
      <Route path="/feedback" element={<Feedback note={note}/>}/>
      <Route path="*" element={<Navigate to="/home" replace/>}/>
    </Routes>
    <TaskAnnouncements/>
    {notice && notice.id === noticeId && <div aria-hidden="true" className="pad-notice" key={notice.id}>{notice.text ?? t(notice.key)}</div>}
    <div className="pad-speech"><SpeechFeedback/></div>
  </div>
}
export default function App() {
  return <LanguageProvider><SpeechProvider><TaskProvider><DeviceProvider><AssistanceProvider><Content/></AssistanceProvider></DeviceProvider></TaskProvider></SpeechProvider></LanguageProvider>
}
