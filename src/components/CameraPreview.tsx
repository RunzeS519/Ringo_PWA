import { useLayoutEffect, useRef, useState } from 'react'
import { useCameraPreview } from '../hooks/useCameraPreview'
import { useI18n } from '../i18n'
import { Button } from './ui/button'

export function CameraPreview({ recipient, onClose }: { recipient: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState(false)
  const camera = useCameraPreview(), { t } = useI18n()
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const running = camera.phase === 'playing' || camera.phase === 'requesting'
  const showStatus = preview && ['requesting', 'error', 'fallback'].includes(camera.phase)
  return <dialog ref={dialog} className={'camera-dialog' + (preview ? ' is-preview' : '')} data-recipient={recipient}
    aria-label={preview ? '远程协助视频' : '是否开启摄像头？'}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="camera-dialog-content">
      {!preview && <h2>是否开启摄像头？</h2>}
      {showStatus && <p className="camera-status" role="status">{t(camera.message)}</p>}
      <div hidden={!preview}><video className={'camera-video' + (camera.phase === 'playing' ? ' is-live' : '')}
        ref={camera.video} autoPlay muted playsInline aria-label="手机或电脑摄像头预览"/></div>
      <div className="dialog-actions">
        {!preview && <Button className="brand-button" onClick={() => { setPreview(true); void camera.start() }}>开启摄像头</Button>}
        {preview && !running && <Button className="brand-button" disabled={camera.requestPending}
          onClick={() => { void camera.start(camera.phase === 'fallback') }}>
          {camera.phase === 'fallback' ? t('camera.useDefault') : '重新开启摄像头'}
        </Button>}
        <Button className="secondary-button" onClick={onClose}>返回</Button>
      </div>
    </div>
  </dialog>
}
