import { createContext,useCallback,useContext,useRef,useState } from 'react'
import type { ReactNode } from 'react'
import { useSpeech } from '../hooks/useSpeech'
import type { TranslationKey } from '../i18n'
export type TaskNotice={id:string;key:TranslationKey;priority:20|30;topic?:string;text?:string}
function useHub(){
  const speech=useSpeech()
  const [notice,setNotice]=useState<TaskNotice|null>(null)
  const serial=useRef(0)
  const notify=useCallback((key:TranslationKey,priority:20|30=30,topic='user-feedback',text?:string)=>{
    const event={id:'task:'+ ++serial.current,key,priority,topic,text}
    setNotice(event);speech.publish(event)
  },[speech.publish])
  const clearTopic=useCallback((topic:string)=>setNotice(current=>current?.topic===topic?null:current),[])
  return {notice,notify,clearTopic,dismiss:()=>setNotice(null)}
}
const Context=createContext<ReturnType<typeof useHub>|null>(null)
export function TaskProvider({children}:{children:ReactNode}){const hub=useHub();return <Context.Provider value={hub}>{children}</Context.Provider>}
export function useTasks(){const value=useContext(Context);if(!value)throw new Error('TaskProvider required');return value}
