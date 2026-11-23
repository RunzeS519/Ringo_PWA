import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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

function screenPath(path: string) {
  const [pathname, search] = path.split('?')
  return pathname === '/support' && new URLSearchParams(search).get('view') === 'camera'
    ? '/support?view=camera'
    : pathname
}

function Content() {
  const location = useLocation(), previous = useRef(''), note = useVoiceNote()
  const { notice } = useTasks(), { t } = useI18n()
  const [visibleNotice,setVisibleNotice] = useState<typeof notice>(null)
  useEffect(() => {
    if (notice && !['readout', 'practice', 'voice-note'].includes(notice.topic ?? '')) setVisibleNotice(notice)
  }, [notice?.id])
  useLayoutEffect(() => {
    if (location.pathname !== '/feedback') note.stop()
  }, [location.pathname, note.stop])
  const currentScreen = screenPath(location.pathname + location.search)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = currentScreen
    if (from === currentScreen) return
    setVisibleNotice(null)
    const entry = Array.from(document.querySelectorAll<HTMLButtonElement>('.screen-content button[data-route]'))
      .find(button => screenPath(button.dataset.route ?? '') === from)
    window.scrollTo(0, 0)
    const target = entry ?? document.querySelector<HTMLButtonElement>('main h1 button')
    target?.focus()
  }, [currentScreen])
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
