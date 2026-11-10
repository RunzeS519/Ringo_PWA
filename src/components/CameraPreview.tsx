import { useCameraPreview } from '../hooks/useCameraPreview'
import { useI18n } from '../i18n'
import { useTasks } from '../state/Tasks'
import { TaskPad } from './TaskPad'

export function CameraPreview() {
  const { t } = useI18n(), camera = useCameraPreview(), { notify } = useTasks()
  const running = camera.phase === 'playing' || camera.phase === 'requesting'
  const key = camera.phase === 'requesting' ? 'camera.cancel' : camera.phase === 'playing' ? 'camera.close' : camera.phase === 'fallback' ? 'camera.useDefault' : 'camera.open'
  const message = t(camera.requestPending && !running ? 'camera.pending' : camera.message)
  return <TaskPad title="本机摄像头" intro="左上控制摄像头，画面只在本机显示。" back="/support" onHelp={() => { if (running) camera.stop() }}
    first={{ label: t(key), detail: message, icon: 'cameraOff', disabled: camera.requestPending && !running,
      press: () => { if (running) camera.stop(); else void camera.start(camera.phase === 'fallback') } }}
    second={{ label: '听预览状态', icon: 'audio', detail: '本机视频 · 无麦克风',
      press: () => notify(camera.message, 20, 'camera', message),
      media: <video className={'pad-video' + (camera.phase === 'playing' ? ' is-live' : '')} ref={camera.video} autoPlay muted playsInline
        aria-hidden={camera.phase !== 'playing'} aria-label={t('camera.videoLabel')}/> }}/>
}
