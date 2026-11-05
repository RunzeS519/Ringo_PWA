import { createContext,useContext,useEffect,useState,useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { DeviceSearchController,presetDeviceService } from '../services/deviceFinder'
import type { DeviceFinderService,FinderState } from '../services/deviceFinder'
import type { TranslationKey } from '../i18n'
import { useTasks } from '../state/Tasks'
export const finderMessages:Record<FinderState,TranslationKey>={idle:'device.idle',searching:'device.loading',found:'device.found','not-found':'device.notFound',unavailable:'device.unavailable',cancelled:'device.cancelled',error:'device.error'}
const Context=createContext<DeviceSearchController|null>(null)
export function DeviceProvider({children,service=presetDeviceService}:{children:ReactNode;service?:DeviceFinderService}){
  const {notify}=useTasks()
  const [controller]=useState(()=>new DeviceSearchController(service,(state)=>notify(finderMessages[state],state==='searching'?20:30,'device-search'),()=>notify('device.persistError')))
  useEffect(()=>()=>controller.dispose(),[controller])
  return <Context.Provider value={controller}>{children}</Context.Provider>
}
export function useDeviceFinder(){const controller=useContext(Context);if(!controller)throw new Error('DeviceProvider required');useSyncExternalStore(controller.subscribe,controller.snapshot);const state=controller.state;return {state,connection:controller.connection,start:controller.start,cancel:controller.cancel,messageKey:finderMessages[state]}}
