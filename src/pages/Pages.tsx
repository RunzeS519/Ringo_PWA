import { useId,useRef,useState } from 'react'
import { Link,useNavigate } from 'react-router-dom'
import { BottomNav,Card,Header,Modal,PrimaryButton } from '../components/UI'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/Icon'
import { useI18n } from '../i18n'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useActivities } from '../hooks/useActivities'
import { useSpeech } from '../hooks/useSpeech'
import { activityTemplates,initialTemplates } from '../data/activities'
import type { ActivityId } from '../data/activities'
import { useTasks } from '../state/Tasks'
import { CameraPreview } from '../components/CameraPreview'
import { useAssistance } from '../state/Assistance'
export function Welcome({role,onRoleChange}:{role:'user'|'trusted';onRoleChange:(role:'user'|'trusted')=>void}){
 const {t}=useI18n(),navigate=useNavigate(),speech=useSpeech()
 return <><Header logo/><main id="main-content" className="welcome-main"><div className="welcome-hero"><img src="/assets/ringo-mark.png" width="152" height="108" alt=""/><h1>{t('welcome.title')}</h1></div><form className="role-form" onSubmit={e=>{e.preventDefault();navigate(role==='user'?'/home':'/trusted')}}><fieldset className="role-options"><legend className="sr-only">{t('welcome.chooseRole')}</legend>{([{id:'user',key:'welcome.user',icon:'user'},{id:'trusted',key:'welcome.helper',icon:'people'}]as const).map(option=><label key={option.id} className={`role-card ${role===option.id?'selected':''}`}><span className="role-icon"><Icon name={option.icon} size={30}/></span><span>{t(option.key)}</span><input type="radio" name="role" value={option.id} checked={role===option.id} onChange={()=>{onRoleChange(option.id);speech.speakOnce(option.id==='user'?'voice.roleUser':'voice.roleHelper','welcome-role')}}/></label>)}</fieldset><PrimaryButton type="submit">{t('common.continue')}</PrimaryButton></form></main></>
}
export function Home(){
 const {t}=useI18n(),{connection}=useDeviceFinder()
 return <><Header home/><main id="main-content" className="home-main optimized-home" aria-labelledby="home-title"><h1 id="home-title" className="sr-only">{t('page.home')}</h1><section className={`connection-disc ${connection?'device-connected':''}`} aria-label={t(connection?'home.connectionLabel':'home.notConnected')}>{connection?<><strong className="connected-battery">{connection.battery}%</strong><span className="connected-check" aria-hidden="true"><Icon name="check" size={24}/></span></>:<><Icon name="device" size={70}/><h2>{t('home.notConnected')}</h2></>}</section><div className="home-actions"><Link className="primary-button" to="/device">{t('device.find')}</Link><Link className="secondary-button" to="/support">{t('home.support')}</Link></div></main><BottomNav/></>
}
export function Device(){
 const {t}=useI18n(),finder=useDeviceFinder(),{notify}=useTasks()
 const connected=finder.connection!==null
 return <><Header title={t('page.device')}/><main id="main-content" className="page-main simplified-device"><section aria-labelledby="device-state"><h2 id="device-state">{t('device.state')}</h2><p id="connection-status" className="connection-label">{t(finder.state==='searching'?'device.searching':connected?'home.connected':'device.idle')}</p><PrimaryButton className="find-primary" aria-describedby={finder.state==='idle'?'connection-status':'find-status'} onClick={()=>{if(finder.state==='searching')finder.cancel();else void finder.start()}}>{t(finder.state==='searching'?'device.cancel':finder.state==='idle'?'device.find':'device.retry')}</PrimaryButton>{finder.state!=='idle'&&<p id="find-status" className="inline-status">{t(finder.messageKey)}</p>}</section><button className="secondary-button feedback-button" onClick={()=>notify('device.feedbackUnavailable')}>{t('device.feedback')}</button></main><BottomNav/></>
}
export function Support(){
 const {t}=useI18n(),assistance=useAssistance()
 return <><Header title={t('page.support')}/><main id="main-content" className="page-main support-main"><div className="support-options optimized-support"><button aria-pressed={assistance.selection==='trusted'} onClick={()=>assistance.choose('trusted')}><Icon name="people" size={34}/><span>{t('support.helper')}</span>{assistance.selection==='trusted'&&<Icon name="check" size={20}/>}</button><button aria-pressed={assistance.selection==='volunteer'} onClick={()=>assistance.choose('volunteer')}><Icon name="volunteer" size={34}/><span>{t('support.volunteer')}</span>{assistance.selection==='volunteer'&&<Icon name="check" size={20}/>}</button></div>{assistance.selection==='trusted'&&<Link className="secondary-button helper-entry" to="/trusted">{t('support.enterHelper')}</Link>}<CameraPreview/></main><BottomNav/></>
}
export function TrustedConnection(){
 const {t}=useI18n(),{connection}=useDeviceFinder(),assistance=useAssistance()
 return <><Header title={t('page.trusted')}/><main id="main-content" className="page-main trusted-main"><Card className="relationship-card" label={t('trusted.jamie')}><div className="relationship-profile"><span className="avatar">杰</span><div><strong>{t(assistance.callState==='connecting'?'trusted.connecting':'trusted.connected')}</strong><span>{t('trusted.limited')}</span></div></div><div className="authorization"><h2>{t('trusted.device')}</h2><div><span>{connection?connection.name:t('home.notConnected')}</span>{connection&&<strong>{connection.battery}%</strong>}</div></div></Card><section aria-labelledby="help-requests"><h2 id="help-requests" tabIndex={-1} className="requests-title">{t('trusted.requests')}</h2><p className="empty-state">{t('trusted.empty')}</p></section><button className="call-button" aria-label={t('trusted.call')} aria-disabled={assistance.callState==='connecting'} onClick={assistance.connectJamie}><span><Icon name="call" size={42}/></span><strong>{t('trusted.call')}</strong></button><Link className="text-button trusted-back" to="/support">{t('common.back')}</Link></main><BottomNav trusted/></>
}
const taskIcons:Record<ActivityId,IconName>={'pour-water':'book',clothes:'book','find-object':'search',elevator:'elevator',washer:'washer'}
const lessons={ 'pour-water':'lesson.pour',clothes:'lesson.clothes','find-object':'lesson.find',elevator:'lesson.elevator',washer:'lesson.washer' } as const
const LESSON_TOPIC='activity-session'
function ActivityDialog({id,returnFocus,onClose}:{id:ActivityId;returnFocus:HTMLElement|null;onClose:()=>void}){
 const {t}=useI18n(),speech=useSpeech(),{notify}=useTasks(),descriptionId=useId()
 const [step,setStep]=useState<number|null>(null)
 const practiceKeys=['activity.practiceReady','activity.practiceCue','activity.practiceEnd'] as const
 const speaking=speech.activeTopic===LESSON_TOPIC
 function advance(){
  if(step===2){onClose();return}
  const next=step===null?0:step+1;setStep(next);notify(practiceKeys[next],20,LESSON_TOPIC)
 }
 return <Modal title={t(activityTemplates[id].name)} descriptionId={speech.mode==='reader'?descriptionId:undefined} returnFocus={returnFocus} onClose={onClose}>
  <p id={descriptionId} className="sr-only">{t(lessons[id])}</p>
  <button className="secondary-button lesson-control" aria-pressed={speaking} onClick={()=>{if(speaking)speech.stopTopic(LESSON_TOPIC);else if(speech.mode==='reader')notify(step===null?lessons[id]:practiceKeys[step],20,LESSON_TOPIC);else speech.speakOnce(step===null?lessons[id]:practiceKeys[step],LESSON_TOPIC)}}>{t(speech.mode==='reader'?'activity.readLesson':speaking?'activity.stopLesson':'activity.lesson')}</button>
  {step!==null&&<p className="practice-step" >{t(practiceKeys[step])}</p>}
  <div className="modal-actions"><PrimaryButton onClick={advance}>{t(step===null?'activity.startPractice':step===2?'activity.end':'activity.next')}</PrimaryButton><button className="secondary-button" onClick={onClose}>{t('common.close')}</button></div>
 </Modal>
}
export function MyMemories(){
 const {t}=useI18n(),activity=useActivities(),speech=useSpeech(),{notify}=useTasks()
 const [selected,setSelected]=useState<ActivityId|null>(null),heading=useRef<HTMLHeadingElement>(null),trigger=useRef<HTMLElement|null>(null)
 function learn(id:ActivityId,button:HTMLButtonElement){trigger.current=button;setSelected(id);speech.speakOnce(lessons[id],LESSON_TOPIC)}
 function close(){speech.stopTopic(LESSON_TOPIC);setSelected(null);notify('activity.closed',20,LESSON_TOPIC)}
 function name(id:ActivityId){return <h3 className="activity-name"><span className="memory-icon"><Icon name={taskIcons[id]} size={26}/></span>{t(activityTemplates[id].name)}</h3>}
 return <><Header back/><main id="main-content" className="page-main memories-main activities-main"><h1>{t('page.memories')}</h1>{(activity.error||activity.writeError)&&<p className="inline-status">{t(activity.writeError?'activity.writeError':'activity.readError')}</p>}
  <section aria-labelledby="saved-activities"><h2 id="saved-activities" ref={heading} tabIndex={-1}>{t('activity.saved')}</h2>{activity.store.items.length?<ul className="activity-list">{activity.store.items.map(item=><li key={item.id} className="activity-card">{name(item.id)}<div className="activity-actions"><button className="secondary-button" aria-haspopup="dialog" aria-label={t('activity.learnLabel',{name:t(activityTemplates[item.id].name)})} onClick={event=>learn(item.id,event.currentTarget)}>{t('activity.learn')}</button><button className="secondary-button" aria-label={t('activity.removeLabel',{name:t(activityTemplates[item.id].name)})} onClick={()=>{if(activity.remove(item.id))heading.current?.focus()}}>{t('activity.remove')}</button></div></li>)}</ul>:<p className="empty-state">{t(activity.error?'activity.readError':'activity.empty')}</p>}</section>
  <section aria-labelledby="activity-templates"><h2 id="activity-templates">{t('activity.templates')}</h2><ul className="activity-list">{([...initialTemplates,'elevator','washer']as ActivityId[]).map(id=>{const saved=activity.store.items.some(item=>item.id===id);return <li key={id} className="activity-card">{name(id)}<div className="activity-actions"><button className="secondary-button" aria-haspopup="dialog" aria-label={t('activity.learnLabel',{name:t(activityTemplates[id].name)})} onClick={event=>learn(id,event.currentTarget)}>{t('activity.learn')}</button><PrimaryButton disabled={saved||activity.error} aria-label={saved?`${t(activityTemplates[id].name)}，${t('activity.addedButton')}`:t('activity.addLabel',{name:t(activityTemplates[id].name)})} onClick={()=>{if(activity.add(id))heading.current?.focus()}}>{t(saved?'activity.addedButton':'activity.add')}</PrimaryButton></div></li>})}</ul></section>
 </main><BottomNav/>{selected&&<ActivityDialog id={selected} returnFocus={trigger.current} onClose={close}/>}</>
}
