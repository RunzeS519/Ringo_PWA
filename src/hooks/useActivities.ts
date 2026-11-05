import { useEffect,useState } from 'react'
import { ACTIVITY_KEY,LEGACY_KEY,readActivities } from '../data/activities'
import type { ActivityId,ActivityStore } from '../data/activities'
import { useTasks } from '../state/Tasks'
export function useActivities(){
  const {notify}=useTasks()
  const load=()=>{try{return {store:readActivities(),error:false}}catch{return {store:{version:1,items:[],promptStyle:'concise'} as ActivityStore,error:true}}}
  const [state,setState]=useState(load)
  const [writeError,setWriteError]=useState(false)
  useEffect(()=>{const sync=(event:StorageEvent)=>{if(event.key===ACTIVITY_KEY||event.key===LEGACY_KEY||event.key===null)setState(load())};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[])
  function commit(change:(store:ActivityStore)=>ActivityStore,key:'activity.added'|'activity.removed'|'activity.preferenceSaved'){
    try{const next=change(readActivities());localStorage.setItem(ACTIVITY_KEY,JSON.stringify(next));setState({store:next,error:false});setWriteError(false);notify(key);return true}
    catch{setWriteError(true);notify('activity.writeError');return false}
  }
  return {store:state.store,error:state.error,writeError,
    add:(id:ActivityId)=>commit(store=>store.items.some(item=>item.id===id)?store:{...store,items:[...store.items,{id,source:'user',addedAt:new Date().toISOString()}]},'activity.added'),
    remove:(id:ActivityId)=>commit(store=>({...store,items:store.items.filter(item=>item.id!==id)}),'activity.removed'),
    preference:(promptStyle:ActivityStore['promptStyle'])=>commit(store=>({...store,promptStyle}),'activity.preferenceSaved')}
}
