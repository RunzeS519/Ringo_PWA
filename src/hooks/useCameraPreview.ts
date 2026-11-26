import { useCallback,useEffect,useRef,useState } from 'react'
import { useTasks } from '../state/Tasks'
import { useSpeech } from './useSpeech'
import type { TranslationKey } from '../i18n'

type CameraPhase='idle'|'requesting'|'playing'|'fallback'|'error'
const stopStream=(stream:MediaStream|null)=>stream?.getTracks().forEach(track=>track.stop())
function errorKey(error:unknown):TranslationKey{
 const name=error instanceof DOMException?error.name:(error as {name?:string})?.name
 if(name==='NotAllowedError'||name==='SecurityError')return 'camera.denied'
 if(name==='NotReadableError'||name==='AbortError')return 'camera.busy'
 if(name==='NotFoundError'||name==='OverconstrainedError')return 'camera.notFound'
 return 'camera.error'
}
// Local preview only: no capture, upload, recording, microphone, or persistence of a stream.
export function useCameraPreview(){
 const {notify,clearTopic}=useTasks(),{stopTopic}=useSpeech(),video=useRef<HTMLVideoElement>(null)
 const [phase,setPhase]=useState<CameraPhase>('idle'),[message,setMessage]=useState<TranslationKey>('camera.off')
 const [requestPending,setRequestPending]=useState(false)
 const stream=useRef<MediaStream|null>(null),pending=useRef(false),mounted=useRef(false),version=useRef(0)
 const release=useCallback(()=>{
  const previous=stream.current;stream.current=null
  previous?.getTracks().forEach(track=>{track.onended=null});stopStream(previous)
  if(video.current){video.current.pause();video.current.srcObject=null}
 },[])
 const stop=useCallback(()=>{
  const wasOpen=!!stream.current||pending.current
  ++version.current;release();setPhase('idle');setMessage('camera.off')
  if(wasOpen)notify('camera.closed',20,'camera')
 },[notify,release])
 useEffect(()=>{
  mounted.current=true
  const hide=()=>{if(document.hidden)stop()}
  const leave=()=>stop()
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',leave)
  return()=>{mounted.current=false;++version.current;release();stopTopic('camera');clearTopic('camera');document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',leave)}
 },[release,stop,stopTopic,clearTopic])
 const start=async(defaultCamera=false)=>{
  if(pending.current||stream.current)return
  const fail=(key:TranslationKey,next:CameraPhase='error')=>{setPhase(next);setMessage(key);notify(key,30,'camera')}
  if(!window.isSecureContext){fail('camera.insecure');return}
  if(!navigator.mediaDevices?.getUserMedia){fail('camera.unsupported');return}
  const token=++version.current
  pending.current=true;setRequestPending(true);setPhase('requesting');setMessage('camera.requesting');notify('camera.requesting',20,'camera')
  try{
   const received=await navigator.mediaDevices.getUserMedia({audio:false,video:defaultCamera?true:{facingMode:{ideal:'environment'}}})
   if(!mounted.current||version.current!==token||document.hidden){stopStream(received);return}
   stream.current=received
   const tracks=received.getVideoTracks(),element=video.current
   if(!element||!tracks.length||tracks.some(track=>track.readyState==='ended'))throw new Error('Missing video track')
   received.getTracks().forEach(track=>{track.onended=()=>{if(mounted.current&&version.current===token){++version.current;release();fail('camera.interrupted')}}})
   element.srcObject=received
   try{await element.play()}catch{throw new DOMException('Preview playback failed','PlaybackError')}
   if(!mounted.current||version.current!==token)return
   const facing=tracks[0].getSettings().facingMode
   const key:TranslationKey=facing==='environment'?'camera.readyRear':'camera.readyDefault'
   setPhase('playing');setMessage(key);notify(key,30,'camera')
  }catch(error){
   if(!mounted.current||version.current!==token)return
   release()
   const name=(error as {name?:string})?.name
   if(!defaultCamera&&(name==='OverconstrainedError'||name==='NotFoundError'))fail('camera.noRear','fallback')
   else fail(errorKey(error))
  }finally{pending.current=false;if(mounted.current)setRequestPending(false)}
 }
 return {video,phase,message,requestPending,start,stop}
}
