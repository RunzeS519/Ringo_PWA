import type { TranslationKey } from '../i18n'
export const activityTemplates={
  'pour-water':{name:'task.pour.name',short:'task.pour.short',detail:'task.pour.detail'},
  clothes:{name:'task.clothes.name',short:'task.clothes.short',detail:'task.clothes.detail'},
  'find-object':{name:'task.find.name',short:'task.find.short',detail:'task.find.detail'},
  elevator:{name:'task.elevator.name',short:'task.elevator.short',detail:'task.elevator.detail'},
  washer:{name:'task.washer.name',short:'task.washer.short',detail:'task.washer.detail'},
} as const satisfies Record<string,{name:TranslationKey;short:TranslationKey;detail:TranslationKey}>
export type ActivityId=keyof typeof activityTemplates
export const initialTemplates:ActivityId[]=['pour-water','clothes','find-object']
export const ACTIVITY_KEY='ringo.activities.v1',LEGACY_KEY='ringo.demo.memories.v1'
export type Activity={id:ActivityId;addedAt:string;source:'user'|'legacy'}
export type ActivityStore={version:1;items:Activity[];promptStyle:'concise'|'detailed'}
const validId=(id:unknown):id is ActivityId=>typeof id==='string'&&Object.hasOwn(activityTemplates,id)
const validDate=(date:unknown):date is string=>typeof date==='string'&&date.length<100&&!Number.isNaN(Date.parse(date))
export function readActivities():ActivityStore {
  const raw=localStorage.getItem(ACTIVITY_KEY)
  if(raw){
    const store=JSON.parse(raw)
    if(store?.version!==1||!Array.isArray(store.items)||store.items.length>100||!['concise','detailed'].includes(store.promptStyle)||!store.items.every((item:Activity)=>item&&validId(item.id)&&validDate(item.addedAt)&&['user','legacy'].includes(item.source))||new Set(store.items.map((item:Activity)=>item.id)).size!==store.items.length)throw new Error('Invalid activity data')
    return {version:1,promptStyle:store.promptStyle,items:store.items.map((item:Activity)=>({id:item.id,addedAt:item.addedAt,source:item.source}))}
  }
  const legacy=localStorage.getItem(LEGACY_KEY)
  if(!legacy)return {version:1,items:[],promptStyle:'concise'}
  const rows=JSON.parse(legacy)
  const mapping:Record<string,ActivityId>={'metro-elevator':'elevator',elevator:'elevator',washer:'washer',keys:'find-object'}
  if(!Array.isArray(rows)||rows.length>50||!rows.every(row=>row&&Object.hasOwn(mapping,row.id)&&validDate(row.savedAt)&&((row.schemaVersion===2&&row.templateId===row.id)||(row.schemaVersion===undefined&&['name','description','content'].every(k=>typeof row[k]==='string'&&row[k].length<=2000)))))throw new Error('Invalid legacy data')
  const items=rows.map(row=>({id:mapping[row.id],addedAt:row.savedAt,source:'legacy' as const}))
  return {version:1,items:items.filter((item,index)=>items.findIndex(other=>other.id===item.id)===index),promptStyle:'concise'}
}
