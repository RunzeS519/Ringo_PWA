import { createContext,useContext,useState } from 'react'
import type { ReactNode } from 'react'
import { useTasks } from './Tasks'
// Browser-local request state. A selection is never reported as a remote connection.
function useAssistanceState(){
 const [selection,setSelection]=useState<'trusted'|'volunteer'|null>(null)
 const [requestState,setRequestState]=useState<'idle'|'pending'|'accepted'|'declined'>('idle')
 const {notify}=useTasks()
 function choose(value:'trusted'|'volunteer'){setSelection(value);setRequestState('pending');notify(value==='trusted'?'support.selectedHelper':'support.selectedVolunteer',20,'assistance-selection')}
 return {selection,choose,requestState,respond:()=>setRequestState('accepted'),decline:()=>setRequestState('declined')}
}
const Context=createContext<ReturnType<typeof useAssistanceState>|null>(null)
export function AssistanceProvider({children}:{children:ReactNode}){const state=useAssistanceState();return <Context.Provider value={state}>{children}</Context.Provider>}
export function useAssistance(){const state=useContext(Context);if(!state)throw Error('AssistanceProvider required');return state}
