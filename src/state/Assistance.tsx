import { createContext,useContext,useEffect,useRef,useState } from 'react'
import type { ReactNode } from 'react'
import { useTasks } from './Tasks'
// All selections and Jamie connection states in this provider are local presentation data.
function useAssistanceState(){
 const [selection,setSelection]=useState<'trusted'|'volunteer'|null>(null)
 const [callState,setCallState]=useState<'connected'|'connecting'>('connected')
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
 const {notify}=useTasks()
 useEffect(()=>()=>clearTimeout(timer.current),[])
 function choose(value:'trusted'|'volunteer'){setSelection(value);notify(value==='trusted'?'support.selectedHelper':'support.selectedVolunteer',20,'assistance-selection')}
 function connectJamie(){if(callState==='connecting')return;setCallState('connecting');notify('trusted.connecting',20,'jamie');timer.current=setTimeout(()=>{setCallState('connected');notify('trusted.ready',30,'jamie')},1200)}
 return {selection,choose,callState,connectJamie}
}
const Context=createContext<ReturnType<typeof useAssistanceState>|null>(null)
export function AssistanceProvider({children}:{children:ReactNode}){const state=useAssistanceState();return <Context.Provider value={state}>{children}</Context.Provider>}
export function useAssistance(){const state=useContext(Context);if(!state)throw Error('AssistanceProvider required');return state}
