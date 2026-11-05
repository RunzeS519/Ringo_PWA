import { createContext,useContext,useId,useLayoutEffect,useRef } from 'react'
import type { ButtonHTMLAttributes,ReactNode } from 'react'
import { Link,NavLink } from 'react-router-dom'
import { Icon } from './Icon'
import { useSpeech } from '../hooks/useSpeech'
import { useI18n } from '../i18n'
import { useTasks } from '../state/Tasks'
export const SettingsContext=createContext<(trigger?:HTMLElement)=>void>(()=>{})
export const useSettings=()=>useContext(SettingsContext)
export function StatusBar(){return <div className="status-bar" aria-hidden="true"><span>Ringo</span></div>}
export function Logo(){return <img className="brand-logo" src="/assets/ringo-logo.png" alt="Ringo" width="108" height="36"/>}
export function VoiceControl(){
 const {t}=useI18n(),speech=useSpeech(),settings=useSettings()
 const key=speech.active?'voice.disableLabel':speech.enabled?'voice.resumeLabel':'voice.readerLabel'
 return <button type="button" className={`voice-control ${speech.active?'voice-active':''}`} aria-label={t(key)} aria-pressed={speech.active} aria-haspopup={speech.mode==='reader'?'dialog':undefined} onClick={event=>{if(speech.active)speech.disable();else if(speech.mode==='ringo')speech.activate();else settings(event.currentTarget)}}><Icon name="audio" size={24}/><span>{t(speech.active?'voice.disable':speech.enabled?'voice.resume':'voice.reader')}</span></button>
}
export function SpeechFeedback(){
 const {t}=useI18n(),speech=useSpeech()
 return <div className="speech-feedback"><p role="status" aria-live="polite" aria-atomic="true">{speech.error?t(speech.error):speech.enabled&&!speech.armed?t('voice.activation'):''}</p><p role="status">{speech.preferenceError?t('voice.saveError'):''}</p></div>
}
// A permanently mounted, SR-first live region. Do not toggle it off with Web Speech state.
export function TaskAnnouncements(){const {notice}=useTasks(),{t}=useI18n();return <p className="sr-only task-announcements" role="status" aria-live="polite" aria-atomic="true"><span key={notice?.id}>{notice?t(notice.key):''}</span></p>}
export function Header({title,logo,back,home}:{title?:string;logo?:boolean;back?:boolean;home?:boolean}){
 const {t}=useI18n(),{notify}=useTasks()
 return <header className={`top-bar ${home?'home-header':''}`}>{back?<Link className="back-button" to="/device"><Icon name="back"/><span>{t('common.back')}</span></Link>:home?<button className="notifications" onClick={()=>notify('home.noNotifications')}><Icon name="bell"/><span>{t('home.notifications')}</span><span className="notification-count" aria-hidden="true">0</span></button>:logo?<Logo/>:<h1 tabIndex={-1}>{title}</h1>}<VoiceControl/></header>
}
export function PrimaryButton({children,className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>){return <button type="button" {...props} className={`primary-button ${className}`}>{children}</button>}
export function Card({children,className='',label}:{children:ReactNode;className?:string;label?:string}){return <section aria-label={label} className={`card ${className}`}>{children}</section>}
export function BottomNav({trusted=false}:{trusted?:boolean}){
 const {t}=useI18n(),settings=useSettings()
 return <nav className="bottom-nav" aria-label={t(trusted?'nav.trusted':'nav.main')}><NavLink to={trusted?'/trusted':'/home'}><Icon name="home"/><span>{t('page.home')}</span></NavLink>{trusted?<><button onClick={()=>document.getElementById('help-requests')?.focus()}><Icon name="requests"/><span>{t('nav.requests')}</span></button><button onClick={event=>settings(event.currentTarget)}><Icon name="settings"/><span>{t('nav.settings')}</span></button></>:<><NavLink to="/device"><Icon name="device"/><span>{t('page.device')}</span></NavLink><NavLink to="/memories"><Icon name="memory"/><span>{t('nav.memory')}</span></NavLink></>}</nav>
}
export function Modal({title,children,onClose,returnFocus,descriptionId}:{title:string;children:ReactNode;onClose:()=>void;returnFocus?:HTMLElement|null;descriptionId?:string}){
 const ref=useRef<HTMLDialogElement>(null),id=useId(),close=useRef(onClose)
 close.current=onClose
 useLayoutEffect(()=>{
  const dialog=ref.current!,trigger=returnFocus??document.activeElement as HTMLElement|null
  dialog.showModal();dialog.querySelector<HTMLElement>('h2')?.focus()
  return()=>{dialog.close();requestAnimationFrame(()=>{if(!dialog.isConnected&&trigger?.isConnected&&!trigger.matches(':disabled'))trigger.focus({preventScroll:true})})}
 },[returnFocus])
 return <dialog ref={ref} className="modal" aria-modal="true" aria-labelledby={id} aria-describedby={descriptionId} onCancel={e=>{e.preventDefault();close.current()}} onKeyDown={e=>{
  if(e.key!=='Tab')return
  const controls=[...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not([type="radio"]),input[type="radio"]:checked,select,textarea,[tabindex="0"]')]
  const first=controls[0],last=controls.at(-1)
  if(e.shiftKey&&(document.activeElement===first||document.activeElement===e.currentTarget.querySelector('h2'))){e.preventDefault();last?.focus()}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
 }}><h2 id={id} tabIndex={-1}>{title}</h2>{children}<TaskAnnouncements/><SpeechFeedback/></dialog>
}
