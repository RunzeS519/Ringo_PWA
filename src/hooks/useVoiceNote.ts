import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpeech } from './useSpeech'

type Phase = 'idle' | 'requesting' | 'recording' | 'finishing' | 'ready' | 'error'
type Clip = { file: File; seconds: number }
const release = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop())
function micError(error: unknown) {
  const name = (error as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return '麦克风权限被拒绝。可在浏览器的站点权限里允许，再选择“开始录音”。'
  if (name === 'NotFoundError') return '找不到麦克风。请连接麦克风，再选择“开始录音”。'
  if (name === 'NotReadableError') return '麦克风暂时无法使用。请关闭占用它的应用，再重试。'
  return '录音未能完成。请选择“开始录音”重试。'
}
export function useVoiceNote() {
  const speech = useSpeech()
  const [phase, setPhase] = useState<Phase>('idle'), [message, setMessage] = useState('选择“开始录音”，就可以说话。')
  const [clip, setClip] = useState<Clip | null>(null), [waiting, setWaiting] = useState(false)
  const pending = useRef(false), version = useRef(0), mounted = useRef(true)
  const preparing = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null), cue = useRef<AudioContext | null>(null)
  const closeCue = useCallback(() => { const ctx = cue.current; cue.current = null; if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {}) }, [])
  const stop = useCallback(() => {
    closeCue()
    if (preparing.current) { release(preparing.current); preparing.current = null }
    const current = recorder.current
    if (current && current.state !== 'inactive') {
      current.stop(); release(current.stream); speech.muteInput(false)
      setPhase('finishing'); setMessage('正在整理录音。')
    } else if (pending.current && !current) {
      ++version.current; speech.muteInput(false); setPhase('idle'); setMessage('已取消。若权限窗口仍打开，请先关闭它。')
    }
  }, [closeCue, speech.muteInput])
  useEffect(() => {
    mounted.current = true
    const hide = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', stop)
    return () => {
      mounted.current = false; ++version.current; closeCue()
      if (preparing.current) { release(preparing.current); preparing.current = null }
      const current = recorder.current
      if (current) { if (current.state !== 'inactive') current.stop(); release(current.stream); recorder.current = null }
      speech.muteInput(false)
      document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', stop)
    }
  }, [stop, closeCue, speech.muteInput])

  async function start() {
    if (pending.current || recorder.current) return
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setPhase('error'); setMessage(!window.isSecureContext ? '当前地址不能使用麦克风。请用受信任的 HTTPS 地址，或在电脑本机预览。' : '这个浏览器不支持网页录音，请换用支持录音的浏览器。'); return
    }
    const token = ++version.current
    pending.current = true; setWaiting(true); setPhase('requesting'); setMessage('请允许麦克风。准备好后即可说话。')
    speech.muteInput(true)
    if (speech.active && window.AudioContext) {
      try { cue.current = new AudioContext(); void cue.current.resume().catch(() => {}) } catch { /* The recording also has screen-reader and vibration cues. */ }
    }
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      if (!mounted.current || token !== version.current || document.hidden) { release(stream); return }
      preparing.current = stream
      const ctx = cue.current
      if (ctx?.state === 'running') {
        const oscillator = ctx.createOscillator(), gain = ctx.createGain()
        oscillator.frequency.value = 660; gain.gain.setValueAtTime(0.07, ctx.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09)
        oscillator.connect(gain).connect(ctx.destination); oscillator.start(); oscillator.stop(ctx.currentTime + 0.1)
        await new Promise(resolve => setTimeout(resolve, 130))
      }
      closeCue(); preparing.current = null
      if (!mounted.current || token !== version.current || document.hidden) { release(stream); return }
      const current = new MediaRecorder(stream), chunks: Blob[] = []
      const started = performance.now()
      current.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      current.onerror = event => {
        if (recorder.current !== current) return
        recorder.current = null; release(current.stream); closeCue(); speech.muteInput(false)
        setPhase('error'); setMessage(micError(event))
      }
      current.onstop = () => {
        release(current.stream)
        if (!mounted.current || recorder.current !== current) return
        recorder.current = null; speech.muteInput(false); closeCue()
        if (!chunks.length) { setPhase('error'); setMessage('没有录到声音。请选择“开始录音”重试。'); return }
        const type = current.mimeType || chunks[0].type
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
        setClip({ file: new File(chunks, 'Ringo-语音反馈.' + ext, { type }), seconds: Math.max(1, Math.round((performance.now() - started) / 1000)) })
        setPhase('ready'); setMessage('录音已就绪，可以回听、保存或分享。')
      }
      recorder.current = current; current.start()
      navigator.vibrate?.(70); setPhase('recording'); setMessage('正在录音。现在可以说话，说完选择“结束录音”。')
    } catch (error) {
      preparing.current = null
      if (stream) release(stream)
      if (token === version.current && mounted.current) {
        recorder.current = null; speech.muteInput(false); setPhase('error'); setMessage(micError(error))
      }
    } finally {
      pending.current = false
      if (mounted.current) setWaiting(false)
      if (!recorder.current) closeCue()
    }
  }
  return { phase, message, clip, waiting, start, stop }
}
