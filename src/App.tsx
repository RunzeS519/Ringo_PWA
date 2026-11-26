import { useLayoutEffect, useRef } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { TaskAnnouncements } from './components/UI'
import { MyMemories, Settings, Support, TrustedConnection, Welcome } from './pages/Pages'
import { Home } from './pages/Home'
import { Feedback } from './pages/Feedback'
import { SpeechProvider } from './hooks/useSpeech'
import { useVoiceNote } from './hooks/useVoiceNote'
import { DeviceProvider } from './hooks/useDeviceFinder'
import { TaskProvider } from './state/Tasks'
import { AssistanceProvider } from './state/Assistance'
import { LanguageProvider } from './i18n'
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
  useLayoutEffect(() => {
    if (location.pathname !== '/feedback') note.stop()
  }, [location.pathname, note.stop])
  const currentScreen = screenPath(location.pathname + location.search)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = currentScreen
    if (from === currentScreen) return
    const entry = Array.from(document.querySelectorAll<HTMLButtonElement>('.screen-content button[data-route]'))
      .find(button => screenPath(button.dataset.route ?? '') === from)
    window.scrollTo(0, 0)
    const target = entry ?? document.querySelector<HTMLButtonElement>('main h1 button')
    target?.focus()
  }, [currentScreen])
  return <div className="app-shell">
    <Routes>
      <Route path="/" element={<Navigate to="/welcome" replace/>}/>
      <Route path="/home" element={identity === 'user' ? <Home/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/settings" element={identity === 'user' ? <Settings/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/welcome" element={<Welcome/>}/>
      <Route path="/device" element={<Navigate to="/home" replace/>}/>
      <Route path="/support" element={identity === 'user' ? <Support key={location.key}/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/trusted" element={identity === 'trusted' ? <TrustedConnection/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/memories" element={identity === 'user' ? <MyMemories/> : <Navigate to="/welcome" replace/>}/>
      <Route path="/feedback" element={identity === 'user' ? <Feedback note={note}/> : <Navigate to="/welcome" replace/>}/>
      <Route path="*" element={<Navigate to="/welcome" replace/>}/>
    </Routes>
    <TaskAnnouncements/>
  </div>
}
export default function App() {
  return <LanguageProvider><SpeechProvider><TaskProvider><DeviceProvider><AssistanceProvider><IdentityProvider><Content/></IdentityProvider></AssistanceProvider></DeviceProvider></TaskProvider></SpeechProvider></LanguageProvider>
}
