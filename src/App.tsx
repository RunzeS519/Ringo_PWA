import { useEffect, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { SpeechFeedback, TaskAnnouncements } from './components/UI'
import { Device, MyMemories, Settings, Support, TrustedConnection, Welcome } from './pages/Pages'
import { Home } from './pages/Home'
import { ReadButton } from './components/Screen'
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
  const [visibleNotice,setVisibleNotice] = useState<typeof notice>(null)
  useEffect(() => {
    if (notice && !['readout', 'practice'].includes(notice.topic ?? '')) setVisibleNotice(notice)
  }, [notice?.id])
  useEffect(() => {
    const from = previous.current
    previous.current = location.pathname + location.search
    if (from.startsWith('/feedback') && location.pathname !== '/feedback') note.stop()
    if (from.split('?')[0] !== location.pathname) setVisibleNotice(null)
    if (from === previous.current) return
    const frame = requestAnimationFrame(() => {
      const trigger = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-route]')).find(button =>
        location.pathname === '/home' ? button.dataset.route?.split('?')[0] === from.split('?')[0] : button.dataset.route === from)
      if (trigger && (location.pathname === '/home' || (!location.search && from.includes('?')))) trigger.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [location.pathname, location.search, note.stop])
  return <div className="app-shell">
    <Routes>
      <Route path="/" element={<Navigate to="/home" replace/>}/>
      <Route path="/home" element={<Home note={note}/>}/>
      <Route path="/settings" element={<Settings/>}/>
      <Route path="/welcome" element={<Welcome/>}/>
      <Route path="/device" element={<Device/>}/>
      <Route path="/support" element={<Support/>}/>
      <Route path="/trusted" element={<TrustedConnection/>}/>
      <Route path="/memories" element={<MyMemories/>}/>
      <Route path="/feedback" element={<Feedback note={note}/>}/>
      <Route path="*" element={<Navigate to="/home" replace/>}/>
    </Routes>
    <TaskAnnouncements/>
    {visibleNotice && <div className="result-notice"><ReadButton label="最新提示" text={visibleNotice.text ?? t(visibleNotice.key)}/></div>}
    <SpeechFeedback/>
  </div>
}
export default function App() {
  return <LanguageProvider><SpeechProvider><TaskProvider><DeviceProvider><AssistanceProvider><Content/></AssistanceProvider></DeviceProvider></TaskProvider></SpeechProvider></LanguageProvider>
}
