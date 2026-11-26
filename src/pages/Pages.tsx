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
import { Button } from '../components/ui/button'
import { Icon } from '../components/Icon'
import { PRESET_DEVICE } from '../services/deviceFinder'

export function Welcome() {
  const identity = useIdentity(), navigate = useNavigate()
  const [selected, setSelected] = useState<'user' | 'trusted'>('user')
  return <Screen title="选择身份" back={null} brandHeader className="welcome-screen">
    <div className="welcome-hero"><img src="/assets/ringo-mark.png" alt=""/><h2>欢迎使用 Ringo</h2></div>
    <fieldset className="identity-options"><legend className="sr-only">选择身份</legend>
      {([['user', '我是 Ringo 用户', 'user'], ['trusted', '我是亲友协助者', 'people']] as const).map(([value, label, icon]) =>
        <label key={value} className={'identity-option' + (selected === value ? ' is-selected' : '')}>
          <input type="radio" name="identity" value={value} checked={selected === value} onChange={() => setSelected(value)}/>
          <span className="identity-avatar" aria-hidden="true"><Icon name={icon} size={30}/></span><strong>{label}</strong><span className="identity-radio" aria-hidden="true"/>
        </label>)}
    </fieldset>
    <Button className="brand-button identity-continue" onClick={() => { identity.choose(selected); navigate(selected === 'user' ? '/home' : '/trusted') }}>继续</Button>
  </Screen>
}

export function Settings() {
  return <Screen title="设置">
    <ActionButton label="选择身份" icon="people" to="/welcome"/>
  </Screen>
}

export function Support() {
  const assistance = useAssistance()
  const [recipient, setRecipient] = useState<string | null>(null)
  function request(kind: 'trusted' | 'volunteer') {
    assistance.choose(kind)
    setRecipient(kind === 'trusted' ? '杰米' : '志愿者')
  }
  return <Screen title="远程协助" className="support-screen">
    <ActionButton label="呼叫杰米" icon="call" detail="亲友联系人" primary press={() => request('trusted')}/>
    <ActionButton label="请求志愿者" icon="people" press={() => request('volunteer')}/>
    {recipient && <CameraPreview recipient={recipient} onClose={() => setRecipient(null)}/>}
  </Screen>
}

export function TrustedConnection() {
  const assistance = useAssistance(), { connection } = useDeviceFinder()
  // This reference dashboard uses the existing presentation fixture, not live telemetry.
  const device = connection ?? PRESET_DEVICE
  const [tab, setTab] = useState<'home' | 'requests' | 'settings'>('home')
  const [camera, setCamera] = useState(false)
  return <Screen title="亲友协助" back={null} brandHeader className="trusted-screen">
    {tab !== 'settings' && <>
      {tab === 'home' && <section className="trusted-card" aria-label="联系人与设备">
        <div className="trusted-contact"><span className="contact-avatar" aria-hidden="true">杰</span><div><h2>已与杰米建立连接</h2><p>受限访问</p></div></div>
        <div className="trusted-device"><div><h3>设备与授权</h3><p>Ringo 设备 · 已连接</p></div>
          <strong className="battery-value" aria-label={'电量 ' + device.battery + '%'}>{device.battery}%</strong></div>
        <Button variant="ghost" className="permission-link">查看授权<Icon name="chevron" size={22}/></Button>
      </section>}
      <section className="trusted-requests" aria-label="协助请求"><h2>协助请求</h2>
        <div className="trusted-card request-card"><h3>协助完成设备配对</h3>
          <p>{assistance.requestState === 'declined' ? '已婉拒本次请求' : assistance.requestState === 'accepted' ? '已响应本次请求' : '未共享摄像头或位置'}</p>
          <div className="request-actions"><Button className="secondary-button" onClick={assistance.decline}>婉拒</Button>
            <Button className="brand-button" onClick={() => { assistance.respond(); setCamera(true) }}>响应请求</Button></div>
        </div>
      </section>
      {tab === 'home' && <Button variant="ghost" className="trusted-call" onClick={() => setCamera(true)} aria-label="呼叫杰米"><span><Icon name="call" size={42}/></span><strong>呼叫</strong></Button>}
    </>}
    {tab === 'settings' && <div className="trusted-settings"><h2>设置</h2><ActionButton label="选择身份" icon="people" to="/welcome"/></div>}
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
