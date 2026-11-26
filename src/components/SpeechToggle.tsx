import { Button } from './ui/button'
import { Icon } from './Icon'
import { useSpeech } from '../hooks/useSpeech'

export function SpeechToggle() {
  const speech = useSpeech()
  return <Button type="button" role="switch" aria-label="Ringo 语音" aria-checked={speech.active}
    aria-describedby="speech-mode-description" className="speech-toggle"
    onClick={speech.active ? speech.disable : speech.activate}>
    <span className="action-icon"><Icon name="audio" size={26}/></span>
    <span className="action-copy"><strong>{speech.active ? '已启用 Ringo 语音' : '使用系统读屏'}</strong>
      <span id="speech-mode-description">{speech.active ? '点击切换为系统读屏' : '点击启用 Ringo 语音'}</span></span>
    <span className="switch-track" aria-hidden="true"><span/></span>
  </Button>
}
