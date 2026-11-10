import { useSpeech } from '../hooks/useSpeech'
import { useI18n } from '../i18n'
import { useTasks } from '../state/Tasks'

export function SpeechFeedback(){
 const {t}=useI18n(),speech=useSpeech()
 return <div className="speech-feedback"><p role="status" aria-live="polite" aria-atomic="true">{speech.error?t(speech.error):speech.enabled&&!speech.armed?t('voice.activation'):''}</p><p role="status">{speech.preferenceError?t('voice.saveError'):''}</p></div>
}
// A permanently mounted, SR-first live region. Do not toggle it off with Web Speech state.
export function TaskAnnouncements(){const {notice}=useTasks(),{t}=useI18n();return <p className="sr-only task-announcements" role="status" aria-live="polite" aria-atomic="true"><span key={notice?.id}>{notice?(notice.text??t(notice.key)):''}</span></p>}
