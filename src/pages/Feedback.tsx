import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionButton, ReadButton, Screen } from '../components/Screen'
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
  function recordAgain() { audio.current?.pause(); setQuery({}, { replace: true }); void note.start() }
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
  const duration = '原声 · ' + (note.clip?.seconds ?? 0) + ' 秒'
  const finishPlayback = () => { setPlaying(false); if (!capture) speech.muteInput(false) }
  return <>
    <audio hidden ref={audio} src={url || undefined} onPlay={() => setPlaying(true)} onPause={finishPlayback} onEnded={finishPlayback}/>
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{note.message}</span>
    <Screen title="语音反馈">
      <ReadButton text={review ? duration + '。刷新前请保存或分享。' : note.message}/>
      <ActionButton primary label={review ? playing ? '停止回听' : '回听原声' : note.phase === 'recording' ? '结束录音' : note.phase === 'requesting' ? '取消开启' : note.phase === 'finishing' ? '整理录音' : '开始录音'}
        icon={review ? playing ? 'stop' : 'play' : capture ? 'stop' : 'mic'}
        disabled={note.phase === 'finishing' || (note.waiting && !capture)}
        press={review ? () => { void listen() } : capture ? note.stop : recordAgain}/>
      {review ? <>
        <ActionButton label={canShare ? '分享原声' : '保存音频'} detail={canShare ? '自行选择接收人' : '下载后可自行转发'} icon="share" press={() => { void deliver() }}/>
        {canShare && <ActionButton label="保存音频" detail="下载到本机" icon="share" press={save}/>}
        <ActionButton label="重新录音" detail="录好后才替换上一段" icon="mic" press={recordAgain}/>
        {delivery && <ReadButton text={delivery}/>}
      </> : <>
        {!capture && file && <ActionButton label="回听上一段" icon="play" press={() => setQuery({ view: 'review' }, { replace: true })}/>}
        <ReadButton text={capture ? '离开页面会停止录音。录音只在本机，分享由你决定。' : '录完可以回听，分享由你决定。'}/>
      </>}
    </Screen>
  </>
}
