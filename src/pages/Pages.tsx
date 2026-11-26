import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ActionButton, ReadButton, Screen } from '../components/Screen'
import { CameraPreview } from '../components/CameraPreview'
import { useI18n } from '../i18n'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { useAssistance } from '../state/Assistance'
import { useTasks } from '../state/Tasks'
import { useActivities } from '../hooks/useActivities'
import { activityTemplates } from '../data/activities'
import type { ActivityId } from '../data/activities'
import { useIdentity } from '../state/Identity'
import { SpeechToggle } from '../components/SpeechToggle'
import { Button } from '../components/ui/button'
import { Icon } from '../components/Icon'

export function Welcome() {
  const identity = useIdentity()
  return <Screen title="选择身份" back={null}>
    <ActionButton label="用户" detail="进入 Ringo 用户端" icon="user" to="/home" press={() => identity.choose('user')}/>
    <ActionButton label="亲友" detail="进入亲友协助端" icon="people" to="/trusted" press={() => identity.choose('trusted')}/>
  </Screen>
}

export function Settings() {
  return <Screen title="语音设置" intro="使用系统读屏时，触摸听取内容，双击激活按钮。">
    <SpeechToggle/>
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
  const assistance = useAssistance()
  const [recipient, setRecipient] = useState<string | null>(null)
  function request(kind: 'trusted' | 'volunteer') {
    assistance.choose(kind)
    setRecipient(kind === 'trusted' ? '杰米' : '志愿者')
  }
  return <Screen title="请求协助">
    <ActionButton label="呼叫杰米" icon="call" detail="亲友联系人" primary press={() => request('trusted')}/>
    <ActionButton label="请求志愿者" icon="people" press={() => request('volunteer')}/>
    {recipient && <CameraPreview recipient={recipient} onClose={() => setRecipient(null)}/>}
  </Screen>
}

export function TrustedConnection() {
  const assistance = useAssistance(), { connection } = useDeviceFinder(), navigate = useNavigate()
  const [tab, setTab] = useState<'home' | 'requests' | 'settings'>('home')
  const [camera, setCamera] = useState(false), [permissions, setPermissions] = useState(false)
  const pending = assistance.selection === 'trusted' && assistance.requestState === 'pending'
  return <Screen title="亲友协助" back={null} brandHeader headerAction={<Button variant="ghost" className="identity-link" onClick={() => navigate('/welcome')}>切换身份</Button>}>
    {tab !== 'settings' && <>
      {tab === 'home' && <section className="trusted-card" aria-label="联系人与设备">
        <div className="trusted-contact"><span className="contact-avatar" aria-hidden="true">杰</span><div><h2>杰米</h2><p>亲友协助 · 受限访问</p></div></div>
        <div className="trusted-device"><div><h3>设备与授权</h3><p>Ringo 设备 · {connection ? '已连接' : '未连接'}</p></div>
          <strong className="battery-value" aria-label={connection ? '电量 ' + connection.battery + '%' : '暂无电量数据'}>{connection ? connection.battery + '%' : '—'}</strong></div>
        <Button variant="ghost" className="permission-link" aria-expanded={permissions} onClick={() => setPermissions(!permissions)}>查看授权<Icon name="chevron" size={22}/></Button>
        {permissions && <p className="permission-detail">摄像头由用户主动开启，画面仅在本机预览。位置未共享。</p>}
      </section>}
      <section className="trusted-requests" aria-label="协助请求"><h2>协助请求</h2>
        <div className="trusted-card request-card"><h3>{pending ? '视频协助请求' : '等待协助请求'}</h3>
          <p>{pending ? '尚未共享摄像头或位置' : assistance.requestState === 'declined' ? '已婉拒本次请求' : assistance.requestState === 'accepted' ? '已响应本次请求' : '当前暂无待处理请求'}</p>
          {pending && <div className="request-actions"><Button className="secondary-button" onClick={assistance.decline}>婉拒</Button>
            <Button className="brand-button" onClick={() => { assistance.respond(); setCamera(true) }}>响应请求</Button></div>}
        </div>
      </section>
      {tab === 'home' && <Button variant="ghost" className="trusted-call" onClick={() => setCamera(true)} aria-label="呼叫杰米"><span><Icon name="call" size={42}/></span><strong>呼叫</strong></Button>}
    </>}
    {tab === 'settings' && <div className="trusted-settings"><h2>设置</h2><SpeechToggle/><ActionButton label="选择身份" icon="people" to="/welcome"/></div>}
    <nav className="trusted-nav" aria-label="亲友端导航">{([
      ['home', '首页', 'home'], ['requests', '请求', 'requests'], ['settings', '设置', 'settings'],
    ] as const).map(([value, label, icon]) => <Button key={value} variant="ghost" aria-current={tab === value ? 'page' : undefined}
      onClick={() => setTab(value)}><Icon name={icon} size={26}/><span>{label}</span></Button>)}</nav>
    {camera && <CameraPreview recipient="杰米" onClose={() => setCamera(false)}/>}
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
