import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Screen } from '../components/Screen'
import { Button } from '../components/ui/button'
import { Icon } from '../components/Icon'
import { useVoiceNote } from '../hooks/useVoiceNote'
import { useSpeech } from '../hooks/useSpeech'

const history = [
  ['2026-11-19', '2026年11月19日', '关于日常练习增加插拔门钥匙的建议'],
  ['2026-11-16', '2026年11月16日', '关于远程协助使用体验的反馈'],
  ['2026-11-12', '2026年11月12日', '关于设备语音提示的建议'],
] as const

export function Feedback({ note }: { note: ReturnType<typeof useVoiceNote> }) {
  const speech = useSpeech(), audio = useRef<HTMLAudioElement>(null), dialog = useRef<HTMLDialogElement>(null)
  const [review, setReview] = useState(false), [playing, setPlaying] = useState(false), [url, setUrl] = useState('')
  const file = note.clip?.file, seenFile = useRef(file), playback = useRef(false)
  const { muteInput } = speech
  function finishPlayback() { playback.current = false; setPlaying(false); muteInput(false) }
  function closeReview() { audio.current?.pause(); finishPlayback(); setReview(false) }
  useEffect(() => {
    if (!file) return
    const next = URL.createObjectURL(file)
    setUrl(next)
    if (file !== seenFile.current) { seenFile.current = file; setReview(true) }
    return () => URL.revokeObjectURL(next)
  }, [file])
  useLayoutEffect(() => {
    const element = dialog.current!
    if (!review) return
    element.showModal()
    return () => element.close()
  }, [review])
  useEffect(() => {
    const player = audio.current
    const pause = () => { if (document.hidden) player?.pause() }
    const leave = () => player?.pause()
    document.addEventListener('visibilitychange', pause); window.addEventListener('pagehide', leave)
    return () => {
      player?.pause()
      if (playback.current) muteInput(false)
      document.removeEventListener('visibilitychange', pause); window.removeEventListener('pagehide', leave)
    }
  }, [muteInput])
  async function listen() {
    const player = audio.current
    if (!player || !url) return
    if (!player.paused) { player.pause(); return }
    playback.current = true; muteInput(true)
    try { player.currentTime = 0; await player.play() } catch { finishPlayback() }
  }
  const capture = ['requesting', 'recording', 'finishing'].includes(note.phase)
  const label = note.phase === 'recording' ? '结束录音' : note.phase === 'requesting' ? '取消开启' : note.phase === 'finishing' ? '整理录音' : '点击录音'
  return <Screen title="语音反馈" className="feedback-screen">
    <div className="feedback-intro"><img src="/assets/ringo-mark.png" alt=""/><p>您有什么建议、问题，<br/>都可以与我们聊一聊！</p></div>
    <Button className="record-button" aria-label={label} disabled={note.phase === 'finishing' || (note.waiting && !capture)}
      onClick={() => { if (capture) note.stop(); else { audio.current?.pause(); finishPlayback(); void note.start() } }}>
      <Icon name={capture ? 'stop' : 'mic'} size={60}/><span>{label}</span>
    </Button>
    <p className={'record-status' + (note.phase === 'error' ? ' is-error' : '')} role="status">{capture || note.phase === 'error' ? note.message : ''}</p>
    <section className="feedback-history" aria-labelledby="feedback-history-title"><h2 id="feedback-history-title">历史反馈</h2>
      {history.map(([date, time, summary]) => <Button key={date} className="feedback-history-row">
        <span><time dateTime={date}>{time}</time><span>{summary}</span></span><Icon name="chevron" size={22}/>
      </Button>)}
    </section>
    <audio hidden ref={audio} src={url || undefined} onPlay={() => setPlaying(true)} onPause={finishPlayback} onEnded={finishPlayback}/>
    <dialog ref={dialog} className="review-dialog" aria-label="我的录音" onCancel={event => { event.preventDefault(); closeReview() }}>
      <div className="dialog-actions">
        <Button className="secondary-button" aria-pressed={playing} onClick={() => { void listen() }}>回听我的录音</Button>
        {/* Upload is a presentation-only entry until a receiving service is configured. */}
        <Button className="brand-button">上传我的反馈</Button>
        <Button className="secondary-button" onClick={closeReview}>返回</Button>
      </div>
      <span className="sr-only" role="status">{playing ? '正在回听录音，再次点击可暂停。' : ''}</span>
    </dialog>
  </Screen>
}
