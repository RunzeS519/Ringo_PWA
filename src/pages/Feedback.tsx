import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { TaskPad } from '../components/TaskPad'
import { useVoiceNote } from '../hooks/useVoiceNote'
import { useSpeech } from '../hooks/useSpeech'
import { useTasks } from '../state/Tasks'

export function Feedback({ note }: { note: ReturnType<typeof useVoiceNote> }) {
  const [query, setQuery] = useSearchParams(), speech = useSpeech(), { notify } = useTasks()
  const [playing, setPlaying] = useState(false), audio = useRef<HTMLAudioElement>(null)
  const [url, setUrl] = useState(''), [delivery, setDelivery] = useState('')
  const file = note.clip?.file
  useEffect(() => {
    if (!file) return
    const next = URL.createObjectURL(file); setUrl(next); setDelivery('')
    return () => URL.revokeObjectURL(next)
  }, [file])
  useEffect(() => {
    const player = audio.current
    const pause = () => { if (document.hidden) player?.pause() }
    const leave = () => player?.pause()
    document.addEventListener('visibilitychange', pause); window.addEventListener('pagehide', leave)
    return () => { document.removeEventListener('visibilitychange', pause); window.removeEventListener('pagehide', leave); if (player && !player.paused) player.pause() }
  }, [])
  useEffect(() => { if (note.phase === 'error') speech.speakOnce('zone.feedback', 'voice-note', note.message) }, [note.phase, note.message, speech.speakOnce])
  const alert = (text: string) => notify('zone.feedback', 20, 'voice-note', text)
  async function listen() {
    const player = audio.current
    if (!player || !url) return
    if (!player.paused) { player.pause(); return }
    speech.muteInput(true)
    try { player.currentTime = 0; await player.play() }
    catch { speech.muteInput(false); alert('录音未能播放。可以重试，或保存后用系统播放器回听。') }
  }
  const canShare = !!file && typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] })
  function save() {
    if (!file || !url) return
    const link = document.createElement('a'); link.href = url; link.download = file.name; link.click()
    setDelivery('已请求保存音频文件。'); alert('已请求保存音频文件，可自行转发。')
  }
  function recordAgain() { setQuery({}, { replace: true }); void note.start() }
  async function deliver() {
    if (!file) return
    audio.current?.pause()
    if (canShare) {
      try { await navigator.share({ files: [file], title: 'Ringo 语音反馈' }); setDelivery('已交给系统分享。'); alert('已交给系统分享。') }
      catch (error) { const text = (error as Error).name === 'AbortError' ? '分享已取消，录音仍可回听。' : '系统分享未完成，录音仍保留。'; setDelivery(text); alert(text) }
    } else save()
  }
  const capture = note.phase === 'recording' || note.phase === 'requesting' || note.phase === 'finishing'
  const review = !!file && !capture && (note.phase === 'ready' || ['review','share','more'].includes(query.get('view') ?? ''))
  const share = review && query.get('view') === 'share'
  const duration = '原声 · ' + (note.clip?.seconds ?? 0) + ' 秒'
  const finishPlayback = () => { setPlaying(false); speech.muteInput(false) }
  return <>
    <audio hidden ref={audio} src={url || undefined} onPlay={() => setPlaying(true)} onPause={finishPlayback} onEnded={finishPlayback}/>
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{note.message}</span>
    {review && query.get('view') === 'more' ? <TaskPad title="保存或重录" intro="保存后，即使刷新网页也能保留音频。" back="/feedback?view=share"
      first={{ label: '保存音频', detail: delivery || '下载到本机', icon: 'share', press: save }}
      second={{ label: '重新录音', detail: '录好再替换上一段', icon: 'mic', press: recordAgain }}/>
    : share ? <TaskPad title="处理录音" intro="保存或分享由你决定。重新录音成功后才替换原声。" back="/feedback"
      first={{ label: canShare ? '分享原声' : '保存音频', detail: delivery || (canShare ? '自行选择接收人' : '保存后可自行转发'), icon: 'share', press: () => { void deliver() } }}
      second={canShare ? { label: '保存或重录', detail: '下载原声或重新录音', icon: 'mic', to: '/feedback?view=more' } :
        { label: '重新录音', detail: '成功后替换上一段', icon: 'mic', press: recordAgain }}/>
    : review ? <TaskPad title="回听反馈" intro={duration + '。录音保留在这次打开的网页里。'} onHelp={() => audio.current?.pause()}
      first={{ label: playing ? '停止回听' : '回听原声', detail: duration, icon: playing ? 'stop' : 'play', press: () => { void listen() } }}
      second={{ label: '处理录音', detail: '刷新前可保存或分享', icon: 'share', to: '/feedback?view=share', press: () => audio.current?.pause() }}/>
    : <TaskPad title="语音反馈" intro={note.message} onHelp={note.stop} exitDetail={capture ? '离开会停止录音' : undefined}
      first={{ label: note.phase === 'recording' ? '结束录音' : note.phase === 'requesting' ? '取消开启' : note.phase === 'finishing' ? '整理录音' : '开始录音',
        detail: note.message, icon: capture ? 'stop' : 'mic', disabled: note.phase === 'finishing' || (note.waiting && !capture),
        press: capture ? note.stop : () => { if (query.has('view')) setQuery({}, { replace: true }); void note.start() } }}
      second={{ label: file && !capture ? '回听上一段' : capture ? '录音状态' : '录音说明', icon: file && !capture ? 'play' : 'audio',
        detail: '本机录制 · 自行分享', to: file && !capture ? '/feedback?view=review' : undefined,
        press: file && !capture ? undefined : () => { alert(capture ? note.message : '左上开始或结束录音。录完可以回听，只有你主动分享才会交给其他人。') } }}/> }
  </>
}
