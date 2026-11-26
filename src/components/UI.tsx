import { useSpeech } from '../hooks/useSpeech'
import { useI18n } from '../i18n'
import { useTasks } from '../state/Tasks'
import { ReadButton } from './Screen'

export function SpeechFeedback(){
 const {t}=useI18n(),speech=useSpeech()
 const message=speech.error?t(speech.error):speech.enabled&&!speech.armed?'网页语音已暂停，可在首页重新启用 Ringo 语音。':''
 return <div className="speech-feedback"><span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{message}{speech.preferenceError?t('voice.saveError'):''}</span>{message&&<ReadButton text={message}/>} {speech.preferenceError&&<ReadButton text={t('voice.saveError')}/>}</div>
}
// A permanently mounted, SR-first live region. Do not toggle it off with Web Speech state.
export function TaskAnnouncements(){const {notice}=useTasks(),{t}=useI18n();return <p className="sr-only task-announcements" role="status" aria-live="polite" aria-atomic="true"><span key={notice?.id}>{notice?(notice.text??t(notice.key)):''}</span></p>}
