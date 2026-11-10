import { Surface } from '../components/TaskPad'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useVoiceNote } from '../hooks/useVoiceNote'

export function FourZoneHome({ note }: { note: ReturnType<typeof useVoiceNote> }) {
  const { connection } = useDeviceFinder()
  return <Surface home title="Ringo 四区首页" intro="每一整块都可触摸。右下进入语音反馈，会请求麦克风。" actions={[
    { label: '连接设备', detail: connection ? '已连接 · 电量 ' + connection.battery + '%' : '查找 Ringo 设备', icon: 'pair', to: '/device' },
    { label: '请求协助', detail: '联系亲友或志愿者', icon: 'people', to: '/support' },
    { label: '练习重复事项', detail: '逐步练习日常操作', icon: 'repeat', to: '/memories' },
    { label: '语音反馈', detail: note.clip ? '回听或分享上次录音' : '进入即录音 · 可先回听', icon: 'mic', to: note.clip ? '/feedback?view=review' : '/feedback',
      press: () => { if (!note.clip) void note.start() } },
  ]}/>
}
