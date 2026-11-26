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
import { IdentityProvider, useIdentity } from './state/Identity'

function screenPath(path: string) {
  const [pathname, search] = path.split('?')
  return pathname === '/support' && new URLSearchParams(search).get('view') === 'camera'
    ? '/support?view=camera'
    : pathname
}

function Content() {
  const location = useLocation(), previous = useRef(''), note = useVoiceNote()
  const { identity } = useIdentity()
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
      <Route path="/" element={<Navigate to="/welcome" replace/>}/>
      <Route path="/home" element={identity === 'user' ? <Home note={note}/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/settings" element={identity === 'user' ? <Settings/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/welcome" element={<Welcome/>}/>
      <Route path="/device" element={identity === 'user' ? <Device/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/support" element={identity === 'user' ? <Support key={location.key}/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/trusted" element={identity === 'trusted' ? <TrustedConnection/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/memories" element={identity === 'user' ? <MyMemories/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/feedback" element={identity === 'user' ? <Feedback note={note}/> : <Navigate to="/welcome" replace/>}/>
      <Route path="*" element={<Navigate to="/welcome" replace/>}/>
    </Routes>
    <TaskAnnouncements/>
    {visibleNotice && !['/support', '/trusted', '/welcome'].includes(location.pathname) && <div className="result-notice"><ReadButton label="最新提示" text={visibleNotice.text ?? t(visibleNotice.key)}/></div>}
    <SpeechFeedback/>
  </div>
}
export default function App() {
  return <LanguageProvider><SpeechProvider><TaskProvider><DeviceProvider><AssistanceProvider><IdentityProvider><Content/></IdentityProvider></AssistanceProvider></DeviceProvider></TaskProvider></SpeechProvider></LanguageProvider>
}
