import { useLayoutEffect } from 'react'
import type { ReactNode } from 'react'
import zh from './zh-CN'
import type { TranslationKey } from './zh-CN'
export type { TranslationKey } from './zh-CN'
export type Locale='zh-CN'
// Keep old preference storage untouched; the current product is Simplified Chinese only.
export const LANGUAGE_KEY='ringo.language.v1'
export function translate(_locale:Locale,key:TranslationKey,params:Record<string,string|number>={}){const text=zh[key]||key;return text.replace(/\{(\w+)\}/g,(match,name:string)=>String(params[name]??match))}
const t=(key:TranslationKey,params?:Record<string,string|number>)=>translate('zh-CN',key,params)
export function LanguageProvider({children}:{children:ReactNode}){useLayoutEffect(()=>{document.documentElement.lang='zh-CN'},[]);return <>{children}</>}
export function useI18n(){return {locale:'zh-CN' as const,t}}
