import { ActionButton, Screen } from '../components/Screen'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useVoiceNote } from '../hooks/useVoiceNote'
import { SpeechToggle } from '../components/SpeechToggle'
import { Button } from '../components/ui/button'
import { useNavigate } from 'react-router-dom'

export function Home({ note }: { note: ReturnType<typeof useVoiceNote> }) {
  const { connection } = useDeviceFinder()
  const navigate = useNavigate()
  return <Screen title="Ringo" back={null} headerAction={<Button className="identity-link" variant="ghost" onClick={() => navigate('/welcome')}>切换身份</Button>}>
    <ActionButton label="连接设备" detail={connection ? '已连接 · 电量 ' + connection.battery + '%' : '查看 Ringo 连接状态'} icon="pair" to="/device"/>
    <ActionButton label="请求协助" detail="联系亲友或志愿者" icon="people" to="/support"/>
    <ActionButton label="日常练习" detail="选一项，即可练习" icon="repeat" to="/memories"/>
    <ActionButton label="语音反馈" detail={note.clip ? '回听或分享上次录音' : '进入后开启麦克风录音，录完可回听'} icon="mic" to="/feedback"
      press={() => { if (!note.clip) void note.start() }}/>
    <div className="screen-footer"><SpeechToggle/></div>
  </Screen>
}
