import { useLayoutEffect, useRef, useState } from 'react'
import { useCameraPreview } from '../hooks/useCameraPreview'
import { useI18n } from '../i18n'
import { Button } from './ui/button'
import { Icon } from './Icon'

// Confirmation precedes permission. Remote media transport is a separate service.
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
  return <dialog ref={dialog} className="camera-dialog" aria-labelledby="camera-dialog-title" aria-describedby="camera-dialog-description"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="camera-dialog-content">
      <span className="dialog-eyebrow"><Icon name="cameraOff" size={22}/>{recipient}</span>
      <h2 id="camera-dialog-title">{preview ? '摄像头画面' : '是否开启摄像头？'}</h2>
      <p id="camera-dialog-description">{preview ? '画面仅在本机预览，可随时返回。' : '由你决定是否开启，返回后摄像头会关闭。'}</p>
      {preview && <p className="camera-status" role="status">{t(camera.message)}</p>}
      <div hidden={!preview}>
        <video className={'camera-video' + (camera.phase === 'playing' ? ' is-live' : '')}
          ref={camera.video} autoPlay muted playsInline aria-label="手机摄像头预览"/>
      </div>
      <div className="dialog-actions">
        {!preview && <Button className="brand-button" onClick={() => { setPreview(true); void camera.start() }}>开启摄像头</Button>}
        {preview && !running && <Button className="brand-button" disabled={camera.requestPending}
          onClick={() => { void camera.start(camera.phase === 'fallback') }}>
          {camera.phase === 'fallback' ? t('camera.useDefault') : '重新开启摄像头'}
        </Button>}
        <Button className="secondary-button" onClick={onClose}>返回请求协助</Button>
      </div>
    </div>
  </dialog>
}
