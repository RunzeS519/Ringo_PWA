import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { translate, useI18n } from '../i18n'
import type { Locale, TranslationKey } from '../i18n'

export const VOICE_KEY = 'ringo.voice-guidance.v1'
export const MODE_KEY = 'ringo.speech-mode.v1'
export type SpeechMode = 'reader' | 'ringo'
function readEnabled(){try{const mode=localStorage.getItem(MODE_KEY);return mode?mode==='ringo':localStorage.getItem(VOICE_KEY)==='on'}catch{return false}}
export type GuidanceEvent = { id: string; key: TranslationKey; priority: 10 | 20 | 25 | 30; topic?: string; manual?: boolean; text?: string }
type QueuedEvent = GuidanceEvent & { expiresAt:number }
export function chooseVoice(voices: SpeechSynthesisVoice[], locale: Locale) {
  return voices.filter(v => /^(zh(?:[-_](CN|SG|TW|Hans(?:-CN)?|Hant(?:-TW)?))?|cmn(?:-CN|-TW)?)$/i.test(v.lang))
    .sort((a,b) => {
      const score=(v:SpeechSynthesisVoice)=>(v.lang.replaceAll('_','-').toLowerCase()===locale.toLowerCase()?100:0)+(/natural|enhanced|premium|neural/i.test(v.name)?20:0)+(v.localService?2:0)
      return score(b)-score(a)
    })[0]
}
function useController() {
  const { locale } = useI18n()
  const localeRef = useRef(locale); localeRef.current = locale
  const [enabled, setEnabled] = useState(readEnabled)
  const enabledRef = useRef(enabled)
  const [armed,setArmed] = useState(false)
  const armedRef=useRef(false)
  const [phase,setPhase]=useState<'idle'|'starting'|'playing'>('idle')
  const [error,setError]=useState<TranslationKey|null>(null)
  const [preferenceError,setPreferenceError]=useState(false)
  const current=useRef<{event:GuidanceEvent;speech:SpeechSynthesisUtterance}|null>(null)
  const queue=useRef<QueuedEvent[]>([])
  const seen=useRef(new Set<string>())
  const generation=useRef(0)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const page=useRef<GuidanceEvent>({id:'initial',key:'guide.welcome',priority:10})
  const routeSignature=useRef('')
  const routeLocale=useRef(locale)
  const routeSerial=useRef(0)
  const voices=useRef<SpeechSynthesisVoice[]>([])
  const quiet=useRef(false)
  const pumpRef=useRef<()=>void>(()=>{})
  const supported=typeof window!=='undefined'&&'speechSynthesis'in window&&'SpeechSynthesisUtterance'in window
  const clearCurrent=useCallback(()=>{
    generation.current++;clearTimeout(timer.current)
    if(current.current){const s=current.current.speech;s.onstart=s.onend=s.onerror=null;current.current=null}
    if(supported)window.speechSynthesis.cancel()
    setPhase('idle')
  },[supported])
  const suspend=useCallback((reason:TranslationKey|null)=>{
    clearCurrent();queue.current=[];armedRef.current=false;setArmed(false);setError(reason)
  },[clearCurrent])
  const pump=useCallback(()=>{
    if(quiet.current||current.current||!queue.current.length)return
    queue.current=queue.current.filter(event=>enabledRef.current&&armedRef.current&&event.expiresAt>Date.now())
    if(!queue.current.length)return
    if(!supported){suspend('voice.unsupported');return}
    voices.current=window.speechSynthesis.getVoices()
    const voice=chooseVoice(voices.current,localeRef.current)
    if(!voice){suspend('voice.noVoice');return}
    const event=queue.current.shift()!
    const token=++generation.current
    try{
      const speech=new SpeechSynthesisUtterance(event.text??translate(localeRef.current,event.key))
      speech.lang=localeRef.current;speech.voice=voice;speech.rate=1
      current.current={event,speech};setPhase('starting')
      const fail=()=>{if(generation.current===token)suspend('voice.error')}
      speech.onstart=()=>{if(generation.current!==token)return;clearTimeout(timer.current);setPhase('playing')}
      speech.onend=()=>{
        if(generation.current!==token)return
        clearTimeout(timer.current);generation.current++;speech.onstart=speech.onend=speech.onerror=null
        current.current=null;setPhase('idle');pumpRef.current()
      }
      speech.onerror=fail
      timer.current=setTimeout(fail,10000)
      window.speechSynthesis.speak(speech)
    }catch{suspend('voice.error')}
  },[supported,suspend])
  pumpRef.current=pump
  const publish=useCallback((event:GuidanceEvent)=>{
    if(current.current?.event.key===event.key&&current.current.event.topic===event.topic&&current.current.event.text===event.text)return
    if(seen.current.has(event.id))return
    seen.current.add(event.id)
    if(seen.current.size>200)seen.current.delete(seen.current.values().next().value!)
    // Reader mode is a hard gate, including explicit lesson/replay requests.
    if(quiet.current||!enabledRef.current||!armedRef.current)return
    const startsTask=event.priority===20||event.manual
    if(startsTask){queue.current=[];clearCurrent()}
    queue.current=queue.current.filter(e=>e.key!==event.key||e.topic!==event.topic)
    // A result replaces obsolete loading for the same task, but not another result.
    if(event.topic)queue.current=queue.current.filter(e=>e.topic!==event.topic)
    if(current.current&&(current.current.event.priority<event.priority||(event.topic&&current.current.event.topic===event.topic)))clearCurrent()
    queue.current=queue.current.filter(e=>event.priority!==10||e.priority!==10)
    queue.current.push({...event,expiresAt:Date.now()+(event.priority===30?45000:15000)});queue.current.sort((a,b)=>b.priority-a.priority);queue.current=queue.current.slice(0,6)
    pumpRef.current()
  },[clearCurrent])
  const route=useCallback((key:TranslationKey,signature:string,text?:string)=>{
    if(routeSignature.current===signature)return
    if(routeLocale.current!==localeRef.current){routeLocale.current=localeRef.current;clearCurrent();queue.current=[]}
    page.current={id:'page:'+signature+':'+ ++routeSerial.current,key,text,priority:10}
    routeSignature.current=signature
    queue.current=queue.current.filter(e=>e.priority===30)
    if(current.current&&current.current.event.priority<30)clearCurrent()
    publish(page.current)
  },[publish,clearCurrent])
  const activate=useCallback(()=>{
    enabledRef.current=true;setEnabled(true);armedRef.current=true;setArmed(true);setError(null)
    try{localStorage.setItem(MODE_KEY,'ringo');localStorage.setItem(VOICE_KEY,'on');setPreferenceError(false)}catch{setPreferenceError(true)}
    clearCurrent();queue.current=[]
    queue.current=[{...page.current,expiresAt:Date.now()+15000}];pumpRef.current() // Within the user's click; no hidden retries.
  },[clearCurrent])
  const disable=useCallback(()=>{
    enabledRef.current=false;setEnabled(false);suspend(null)
    try{localStorage.setItem(MODE_KEY,'reader');localStorage.setItem(VOICE_KEY,'off');setPreferenceError(false)}catch{setPreferenceError(true)}
  },[suspend])
  const replay=useCallback(()=>{
    if(!enabledRef.current)return
    if(!armedRef.current){activate();return}
    if(current.current&&current.current.event.priority<30)clearCurrent()
    queue.current=queue.current.filter(event=>event.priority===30)
    publish({...page.current,id:'repeat:'+Date.now()})
  },[activate,publish,clearCurrent])
  useEffect(()=>{
    if(!supported)return
    const load=()=>{voices.current=window.speechSynthesis.getVoices()};load()
    const hide=()=>{if(document.hidden)suspend(null)}
    const leave=()=>suspend(null)
    const sync=(e:StorageEvent)=>{if(e.key===MODE_KEY||e.key===VOICE_KEY||e.key===null){const next=readEnabled();enabledRef.current=next;setEnabled(next);suspend(null)}}
    window.speechSynthesis.addEventListener('voiceschanged',load)
    document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',leave);window.addEventListener('storage',sync)
    return()=>{window.speechSynthesis.removeEventListener('voiceschanged',load);document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',leave);window.removeEventListener('storage',sync);clearCurrent();queue.current=[]}
  },[supported,suspend,clearCurrent])
  const manualSerial=useRef(0)
  const speakOnce=useCallback((key:TranslationKey,topic:string,text?:string)=>{if(!enabledRef.current||!armedRef.current)return;setError(null);publish({id:'manual:'+ ++manualSerial.current,key,topic,text,priority:25,manual:true})},[publish])
  const stopTopic=useCallback((topic:string)=>{queue.current=queue.current.filter(event=>event.topic!==topic);if(current.current?.event.topic===topic)clearCurrent();pumpRef.current()},[clearCurrent])
  const cancelSecondary=useCallback(()=>{
    queue.current=queue.current.filter(event=>event.priority===30)
    if(current.current&&current.current.event.priority<30)clearCurrent()
    pumpRef.current()
  },[clearCurrent])
  const muteInput=useCallback((value:boolean)=>{quiet.current=value;if(value){clearCurrent();queue.current=[]}},[clearCurrent])
  return {muteInput,mode:(enabled?'ringo':'reader') as SpeechMode,enabled,armed,active:enabled&&armed,phase,error,preferenceError,publish,route,activate,disable,replay,cancelSecondary,speakOnce,stopTopic,activeTopic:current.current?.event.topic??null}
}
const SpeechContext=createContext<ReturnType<typeof useController>|null>(null)
export function SpeechProvider({children}:{children:ReactNode}){const speech=useController();return <SpeechContext.Provider value={speech}>{children}</SpeechContext.Provider>}
export function useSpeech(){const speech=useContext(SpeechContext);if(!speech)throw new Error('SpeechProvider required');return speech}
