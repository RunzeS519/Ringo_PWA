import { ActionButton, Screen } from '../components/Screen'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useVoiceNote } from '../hooks/useVoiceNote'

export function Home({ note }: { note: ReturnType<typeof useVoiceNote> }) {
  const { connection } = useDeviceFinder()
  return <Screen title="Ringo" back={null}>
    <ActionButton label="连接设备" detail={connection ? '已连接 · 电量 ' + connection.battery + '%' : '查看 Ringo 连接状态'} icon="pair" to="/device"/>
    <ActionButton label="请求协助" detail="联系亲友或志愿者" icon="people" to="/support"/>
    <ActionButton label="日常练习" detail="选一项，即可练习" icon="repeat" to="/memories"/>
    <ActionButton label="语音反馈" detail={note.clip ? '回听或分享上次录音' : '进入即可说话，录完可回听'} icon="mic" to={note.clip ? '/feedback?view=review' : '/feedback'}
      press={() => { if (!note.clip) void note.start() }}/>
    <div className="screen-footer"><ActionButton label="语音设置" detail="默认使用系统读屏" icon="settings" to="/settings"/></div>
  </Screen>
}
