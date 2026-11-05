import { Card,PrimaryButton } from './UI'
import { Icon } from './Icon'
import { useCameraPreview } from '../hooks/useCameraPreview'
import { useI18n } from '../i18n'

export function CameraPreview(){
 const {t}=useI18n(),camera=useCameraPreview()
 const running=camera.phase==='playing'||camera.phase==='requesting'
 return <Card className="camera-preview" label={t('support.previewLabel')}>
  <div className="preview-heading"><h2>{t('support.camera')}</h2><span>{t('support.notShared')}</span></div>
  <div className="camera-stage">
   <video ref={camera.video} autoPlay playsInline muted aria-hidden={camera.phase!=='playing'} aria-label={t('camera.videoLabel')}/>
   {camera.phase!=='playing'&&<Icon className="camera-off" name="cameraOff" size={100}/>}
  </div>
  <PrimaryButton aria-describedby="camera-status" disabled={camera.requestPending&&!running} onClick={()=>{if(running)camera.stop();else void camera.start(camera.phase==='fallback')}}>{t(camera.phase==='requesting'?'camera.cancel':camera.phase==='playing'?'camera.close':camera.phase==='fallback'?'camera.useDefault':'camera.open')}</PrimaryButton>
  {camera.phase!=='idle'&&<p id="camera-status" className="camera-status">{t(camera.message)}</p>}
  {camera.phase==='idle'&&<span id="camera-status" className="sr-only">{t(camera.requestPending?'camera.pending':'camera.off')}</span>}
 </Card>
}
