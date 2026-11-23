import { useLocation, useSearchParams } from 'react-router-dom'
import { ActionButton, ReadButton, Screen } from '../components/Screen'
import { CameraPreview } from '../components/CameraPreview'
import { useI18n } from '../i18n'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useAssistance } from '../state/Assistance'
import { useTasks } from '../state/Tasks'
import { useSpeech } from '../hooks/useSpeech'
import { useActivities } from '../hooks/useActivities'
import { activityTemplates } from '../data/activities'
import type { ActivityId } from '../data/activities'

export function Welcome() {
  return <Screen title="选择身份" back="/settings" backLabel="返回语音设置">
    <ActionButton label="Ringo 用户" icon="user" to="/home"/>
    <ActionButton label="亲友协助者" icon="people" to="/trusted"/>
  </Screen>
}

export function Settings() {
  const speech = useSpeech()
  return <Screen title="语音设置" intro="使用系统读屏时，触摸听取内容，双击激活按钮。">
    <ActionButton label={speech.active ? '使用系统读屏' : '启用 Ringo 语音'} icon="audio"
      detail={speech.active ? '关闭网页语音，使用手机自带读屏' : '仅在未使用系统读屏时开启'}
      press={speech.active ? speech.disable : speech.activate}/>
    <ActionButton label="选择身份" icon="people" to="/welcome"/>
  </Screen>
}

export function Device() {
  const finder = useDeviceFinder(), { t } = useI18n()
  const busy = finder.state === 'searching', device = finder.connection
  const status = device && !busy ? device.name + ' · 电量 ' + device.battery + '%' : t(finder.messageKey)
  return <Screen title="设备连接">
    <ReadButton label="设备状态" text={status}/>
    <ActionButton label={busy ? '取消查找' : finder.state === 'idle' ? '查找设备' : '重新查找'} icon={busy ? 'stop' : 'pair'}
      detail="本地演示 · Ringo0374" primary press={busy ? finder.cancel : finder.start}/>
  </Screen>
}

export function Support() {
  const [query] = useSearchParams(), assistance = useAssistance(), { notify } = useTasks()
  if (query.get('view') === 'camera') return <CameraPreview/>
  return <Screen title="请求协助" intro="当前为演示流程，暂不能接通真人。">
    <ActionButton label={assistance.callState === 'connecting' ? '正在联系杰米' : '呼叫杰米'} icon="call" detail="亲友联系人" primary
      disabled={assistance.callState === 'connecting'} press={() => { assistance.choose('trusted'); assistance.connectJamie() }}/>
    <ActionButton label="请求志愿者" detail="暂未接入志愿服务" icon="people" press={() => {
      assistance.choose('volunteer'); notify('support.volunteerUnavailable', 20, 'assistance-selection')
    }}/>
    <ActionButton label="本机摄像头" detail="画面仅在本机预览" icon="cameraOff" to="/support?view=camera"/>
  </Screen>
}

export function TrustedConnection() {
  const assistance = useAssistance(), { connection } = useDeviceFinder()
  const status = (connection ? connection.name + '，电量 ' + connection.battery + '%。' : '尚未连接 Ringo 设备。') + '当前没有协助请求。'
  return <Screen title="亲友协助" back="/welcome" backLabel="返回选择身份">
    <ReadButton label="请求状态" text={status}/>
    <ActionButton label={assistance.callState === 'connecting' ? '正在联系杰米' : '呼叫杰米'} detail="演示流程，不会拨出电话" icon="call" primary
      press={assistance.connectJamie} disabled={assistance.callState === 'connecting'}/>
  </Screen>
}

const rehearsals: Record<ActivityId, string> = {
  'pour-water': '用空杯练习：摸到杯把和杯口，再把杯子放稳。不用倒水。',
  clothes: '选一件熟悉的衣物，摸到领口和识别标记，说出还想确认的特征。',
  'find-object': '把熟悉的物品放在手边，用钟点方位说出它的位置。',
  elevator: '说出搭电梯时需要确认的楼层或方向。这次只做口头练习。',
  washer: '说出想用的洗衣程序，以及需要确认的按钮。不用启动机器。',
}
const ids = Object.keys(activityTemplates) as ActivityId[]
export function MyMemories() {
  const { state } = useLocation()
  const [query, setQuery] = useSearchParams(), activities = useActivities(), { t } = useI18n(), { notify } = useTasks()
  const stored = activities.store.items.map(item => item.id)
  const order = [...stored, ...ids.filter(id => !stored.includes(id))]
  const selected = ids.find(id => id === query.get('item'))
  return <Screen title="日常练习" intro="选一项，听完提示就可以练习。">
    {order.map(id => <ActionButton key={id} label={'练习' + t(activityTemplates[id].name)} icon="repeat"
      detail={selected === id ? rehearsals[id] : stored.includes(id) ? '常用事项' : undefined} selected={selected === id}
      press={() => {
        setQuery({ item: id }, { replace: true, state })
        notify('activity.practiceCue', 20, 'practice', t(activityTemplates[id].name) + '。' + rehearsals[id])
      }}/>)}
    {selected && <div className="screen-footer"><ActionButton label={stored.includes(selected) ? '移出常用' : '加入常用'} icon="book"
      detail="常用事项优先出现" disabled={activities.error}
      press={() => stored.includes(selected) ? activities.remove(selected) : activities.add(selected)}/></div>}
    {(activities.error || activities.writeError) && <ReadButton text={t(activities.error ? 'activity.readError' : 'activity.writeError')}/>}
  </Screen>
}
