import { useCameraPreview } from '../hooks/useCameraPreview'
import { useI18n } from '../i18n'
import { ActionButton, ReadButton, Screen } from './Screen'

export function CameraPreview() {
  const { t } = useI18n(), camera = useCameraPreview()
  const running = camera.phase === 'playing' || camera.phase === 'requesting'
  const key = camera.phase === 'requesting' ? 'camera.cancel' : camera.phase === 'playing' ? 'camera.close' : camera.phase === 'fallback' ? 'camera.useDefault' : 'camera.open'
  const message = t(camera.requestPending && !running ? 'camera.pending' : camera.message)
  return <Screen title="本机摄像头" back="/support" backLabel="返回请求协助">
    <ReadButton label="预览状态" text={message}/>
    <ActionButton label={t(key)} detail="本机预览 · 不开启麦克风" icon="cameraOff" primary disabled={camera.requestPending && !running}
      press={() => { if (running) camera.stop(); else void camera.start(camera.phase === 'fallback') }}/>
    <video className={'camera-video' + (camera.phase === 'playing' ? ' is-live' : '')} ref={camera.video} autoPlay muted playsInline aria-hidden="true"/>
  </Screen>
}
