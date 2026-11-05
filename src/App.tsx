import { useEffect,useLayoutEffect,useRef,useState } from 'react'
import { Navigate,Route,Routes,useLocation } from 'react-router-dom'
import { SettingsContext,SpeechFeedback,StatusBar,TaskAnnouncements } from './components/UI'
import { VoiceSettings } from './components/VoiceSettings'
import { Device,Home,MyMemories,Support,TrustedConnection,Welcome } from './pages/Pages'
import { SpeechProvider,useSpeech } from './hooks/useSpeech'
import { DeviceProvider } from './hooks/useDeviceFinder'
import { TaskProvider,useTasks } from './state/Tasks'
import { AssistanceProvider } from './state/Assistance'
import { LanguageProvider,useI18n } from './i18n'
import type { TranslationKey } from './i18n'
const titles:Record<string,TranslationKey>={'/':'page.welcome','/home':'page.home','/device':'page.device','/support':'page.support','/trusted':'page.trusted','/memories':'page.memories'}
const guides:Record<string,TranslationKey>={'/':'guide.welcome','/home':'guide.home','/device':'guide.device','/support':'guide.support','/trusted':'guide.trusted','/memories':'guide.activities'}
function Content(){
 const location=useLocation(),{t}=useI18n(),speech=useSpeech(),{notice,dismiss}=useTasks()
 const [settingsOpen,setSettingsOpen]=useState(false),[role,setRole]=useState<'user'|'trusted'>('user')
 const shell=useRef<HTMLDivElement>(null),settingsTrigger=useRef<HTMLElement|null>(null)
 useLayoutEffect(()=>{document.title=t('common.title',{page:t(titles[location.pathname]??'page.welcome')})},[location.pathname,t])
 useEffect(()=>{
  setSettingsOpen(false);window.scrollTo(0,0)
  const frame=requestAnimationFrame(()=>{
   const heading=shell.current?.querySelector<HTMLElement>('main h1,header h1')
   const target=heading?.classList.contains('sr-only')?shell.current?.querySelector<HTMLElement>('main'):heading
   if(target){target.tabIndex=-1;target.focus({preventScroll:true})}
  })
  return()=>cancelAnimationFrame(frame)
 },[location.pathname])
 useLayoutEffect(()=>{if(titles[location.pathname])speech.route(guides[location.pathname],location.pathname+':'+location.key)},[location.pathname,location.key,speech.route])
 return <SettingsContext.Provider value={trigger=>{settingsTrigger.current=trigger??document.activeElement as HTMLElement;setSettingsOpen(true)}}><div ref={shell} className="app-shell"><a className="skip-link" href="#main-content">{t('common.skip')}</a><StatusBar/>
  <Routes><Route path="/" element={<Welcome role={role} onRoleChange={setRole}/>}/><Route path="/home" element={<Home/>}/><Route path="/device" element={<Device/>}/><Route path="/support" element={<Support/>}/><Route path="/trusted" element={<TrustedConnection/>}/><Route path="/memories" element={<MyMemories/>}/><Route path="/language" element={<Navigate to="/" replace/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes>
  <footer className="utility-bar">{location.pathname!=='/trusted'&&<button className="text-button" onClick={event=>{settingsTrigger.current=event.currentTarget;setSettingsOpen(true)}}>{t('voice.settings')}</button>}</footer>
  <SpeechFeedback/><TaskAnnouncements/>
  <aside className={`action-notice ${notice&&notice.topic!=='camera'?'visible':''}`} aria-label={t('common.feedback')}><p>{notice&&notice.topic!=='camera'?t(notice.key):''}</p>{notice&&notice.topic!=='camera'&&<button className="secondary-button" onClick={()=>{dismiss();const target=shell.current?.querySelector<HTMLElement>('main h1,header h1,main');if(target){target.tabIndex=-1;target.focus({preventScroll:true})}}}>{t('common.dismiss')}</button>}</aside>
  {settingsOpen&&<VoiceSettings returnFocus={settingsTrigger.current} onClose={()=>setSettingsOpen(false)}/>}
 </div></SettingsContext.Provider>
}
export default function App(){return <LanguageProvider><SpeechProvider><TaskProvider><DeviceProvider><AssistanceProvider><Content/></AssistanceProvider></DeviceProvider></TaskProvider></SpeechProvider></LanguageProvider>}
