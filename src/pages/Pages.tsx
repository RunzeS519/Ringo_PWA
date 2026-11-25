import { useSearchParams } from 'react-router-dom'
import { TaskPad } from '../components/TaskPad'
import { CameraPreview } from '../components/CameraPreview'
import { useI18n } from '../i18n'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useAssistance } from '../state/Assistance'
import { useTasks } from '../state/Tasks'
import { useActivities } from '../hooks/useActivities'
import { activityTemplates } from '../data/activities'
import type { ActivityId } from '../data/activities'

export function Welcome() {
  return <TaskPad title="选择身份" intro="左上进入用户首页，右上进入亲友端。"
    first={{ label: 'Ringo 用户', icon: 'user', to: '/home' }}
    second={{ label: '亲友协助者', icon: 'people', to: '/trusted' }}/>
}

export function Device() {
  const finder = useDeviceFinder(), { t } = useI18n(), { notify } = useTasks()
  const busy = finder.state === 'searching', device = finder.connection
  const status = device && !busy ? device.name + ' · 设备在线，尚未验证语音或识别服务' : t(finder.messageKey)
  const findAndOpen = async () => {
    const found = await finder.start()
    if (found && window.location.pathname === '/device') window.location.assign(found.url)
  }
  return <TaskPad title="设备连接" intro="查找当前在线的 Ringo 设备，并听取状态。"
    first={{ label: busy ? '取消查找' : finder.state === 'idle' || finder.state === 'unavailable' ? '查找设备' : '重新查找', icon: busy ? 'stop' : 'pair',
      detail: '找到设备后打开摄像头画面', press: busy ? finder.cancel : findAndOpen }}
    second={{ label: '听设备状态', icon: 'device', detail: status, press: () => notify(finder.messageKey, 20, 'device-status', status) }}/>
}

export function Support() {
  const [query] = useSearchParams(), { choose } = useAssistance(), { notify } = useTasks()
  if (query.get('view') === 'camera') return <CameraPreview/>
  if (query.get('view') === 'contacts') return <TaskPad title="选择协助对象" intro="这里演示联系流程，无法接通真人。" back="/support"
    first={{ label: '联系亲友', detail: '杰米', icon: 'call', to: '/trusted', press: () => choose('trusted') }}
    second={{ label: '请求志愿者', detail: '暂未接入志愿服务', icon: 'people', press: () => {
      choose('volunteer'); notify('support.volunteerUnavailable', 20, 'assistance-selection')
    } }}/>
  return <TaskPad title="请求协助" intro="选择协助对象，或开启仅自己可见的摄像头预览。"
    first={{ label: '选择联系人', detail: '亲友或志愿者', icon: 'people', to: '/support?view=contacts' }}
    second={{ label: '本机摄像头', detail: '画面仅在本机预览', icon: 'cameraOff', to: '/support?view=camera' }}/>
}

export function TrustedConnection() {
  const assistance = useAssistance(), { connection } = useDeviceFinder(), { notify } = useTasks()
  const status = (connection ? connection.name + '在线。' : '尚未找到在线的 Ringo 设备。') + '当前没有协助请求。'
  return <TaskPad title="亲友协助" intro="这是杰米的演示联系人界面。" back="/support?view=contacts"
    first={{ label: assistance.callState === 'connecting' ? '正在联系' : '呼叫杰米', detail: '演示流程，不会拨出电话', icon: 'call', press: assistance.connectJamie, disabled: assistance.callState === 'connecting' }}
    second={{ label: '听请求状态', detail: '设备与协助请求', icon: 'requests', press: () => notify('trusted.empty', 20, 'jamie', status) }}/>
}

const rehearsals: Record<ActivityId, [string, string]> = {
  'pour-water': ['先用空杯练习，摸到杯把和杯口。', '把空杯放稳，确认杯口在哪里。这次练习不用倒水。'],
  clothes: ['选一件熟悉的衣物，摸到它的领口。', '找出你惯用的识别标记，说出还想确认的特征。'],
  'find-object': ['选一件熟悉的物品，放在手边的桌面上。', '用钟点方位描述物品相对你的位置。'],
  elevator: ['回想一次搭电梯时想确认的信息。', '说出需要询问的楼层或方向。这次只做口头练习。'],
  washer: ['想一想你要用的洗衣程序。', '说出需要确认的按钮或状态。这次不用启动机器。'],
}
const ids = Object.keys(activityTemplates) as ActivityId[]
export function MyMemories() {
  const [query] = useSearchParams(), activities = useActivities(), { t } = useI18n(), { notify } = useTasks()
  const stored = activities.store.items.map(item => item.id)
  const order = [...stored, ...ids.filter(id => !stored.includes(id))]
  const id = order.find(value => value === query.get('item')) ?? order[0]
  const name = t(activityTemplates[id].name), saved = stored.includes(id)
  const picker = '/memories?item=' + id, lesson = picker + '&stage=lesson'
  const stage = query.get('stage'), steps = rehearsals[id]
  if (stage === '1' || stage === '2') {
    const last = stage === '2', line = steps[last ? 1 : 0]
    return <TaskPad title={name + ' · 第' + stage + '步'} intro={line} back={lesson} backLabel="退出练习"
      first={{ label: last ? '完成练习' : '下一步', detail: line, icon: last ? 'check' : 'chevron',
        to: last ? picker : picker + '&stage=2', press: last ? () => notify('activity.practiceEnd', 20, 'practice', name + '练习完成。') : undefined }}
      second={{ label: '重听这一步', icon: 'repeat', press: () => notify('activity.practiceCue', 20, 'practice', line) }}/>
  }
  if (stage === 'lesson') return <TaskPad title={name + '练习'} intro="可以开始两步练习，也可以管理常用事项。" back={picker} backLabel="返回选项"
    first={{ label: '开始练习', detail: '共两步 · 可随时退出', icon: 'play', to: picker + '&stage=1' }}
    second={{ label: saved ? '移出常用' : '加入常用', icon: 'book', detail: activities.error || activities.writeError ? t(activities.error ? 'activity.readError' : 'activity.writeError') : saved ? '已在常用事项中' : '常用事项优先出现',
      disabled: activities.error, press: () => saved ? activities.remove(id) : activities.add(id) }}/>
  const next = order[(order.indexOf(id) + 1) % order.length]
  return <TaskPad title="重复事项练习" intro={'当前事项是' + name + '。左上进入，右上换一项。'}
    first={{ label: '练习' + name, detail: saved ? '常用事项' : '日常练习', icon: 'repeat', to: lesson }}
    second={{ label: '换个事项', detail: '下一项 · ' + t(activityTemplates[next].name), icon: 'chevron', to: '/memories?item=' + next }}/>
}
