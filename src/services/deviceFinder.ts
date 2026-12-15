export const PRESET_DEVICE={name:'Ringo0374',battery:82,connected:true,source:'preset',version:1} as const
export const DEVICE_SESSION_KEY='ringo.presentation.device.v1'
export type DeviceConnection=typeof PRESET_DEVICE
export type FindResult='found'|'not-found'|'unavailable'
export interface DeviceFinderService {readonly available:boolean;find(signal:AbortSignal):Promise<FindResult>}
// Explicitly authorized local presentation adapter. No Bluetooth, location or backend calls.
export const presetDeviceService:DeviceFinderService={available:true,find(signal){return new Promise((resolve,reject)=>{
 if(signal.aborted){reject(new DOMException('Cancelled','AbortError'));return}
 const cancel=()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'))}
 const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve('found')},1600)
 signal.addEventListener('abort',cancel,{once:true})
})}}
export const unavailableDeviceService:DeviceFinderService={available:false,async find(){return 'unavailable'}}
export type FinderState='idle'|'searching'|FindResult|'cancelled'|'error'
function loadConnection():DeviceConnection|null{try{const value=JSON.parse(localStorage.getItem(DEVICE_SESSION_KEY)||'null');return value?.source==='preset'&&value.version===1&&value.name==='Ringo0374'&&[82,85].includes(value.battery)&&value.connected===true?PRESET_DEVICE:null}catch{return null}}
export class DeviceSearchController {
 connection:DeviceConnection|null=loadConnection()
 state:FinderState=this.connection?'found':'idle'
 private abort:AbortController|null=null
 private revision=0
 private snapshotRevision=0
 private listeners=new Set<()=>void>()
 constructor(private service:DeviceFinderService,private event:(state:FinderState,id:number)=>void,private persistError:()=>void=()=>{}){}
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener)}}
 snapshot=()=>this.snapshotRevision
 private update(state:FinderState,id:number){this.state=state;this.snapshotRevision++;this.listeners.forEach(fn=>fn());this.event(state,id)}
 start=async()=>{
  if(this.state==='searching')return
  const id=++this.revision;this.abort=new AbortController();this.update('searching',id)
  try{const result=await this.service.find(this.abort.signal);if(!['found','not-found','unavailable'].includes(result))throw Error('Invalid device response');if(id!==this.revision)return
   let failed=false
   if(result==='found'){this.connection=PRESET_DEVICE;try{localStorage.setItem(DEVICE_SESSION_KEY,JSON.stringify(PRESET_DEVICE))}catch{failed=true}}
   this.update(result,id);if(failed)this.persistError()
  }catch{if(id===this.revision)this.update('error',id)}
 }
 cancel=()=>{if(this.state!=='searching')return;this.abort?.abort();this.update('cancelled',++this.revision)}
 dispose=()=>{++this.revision;this.abort?.abort();this.listeners.clear()}
}
