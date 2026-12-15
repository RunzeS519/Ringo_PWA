import { Screen } from '../components/Screen'
import { useDeviceFinder } from '../hooks/useDeviceFinder'
import { Button } from '../components/ui/button'
import { Icon } from '../components/Icon'
import { useNavigate } from 'react-router-dom'

export function Home() {
  const finder = useDeviceFinder(), { connection } = finder
  const navigate = useNavigate()
  const busy = finder.state === 'searching'
  const circumference = 2 * Math.PI * 108
  return <Screen title="早上好，杰米" leading={<img className="greeting-mark" src="/assets/ringo-mark.png" alt=""/>} back={null} className="home-screen">
    <div className={'battery-ring' + (connection && !busy ? ' is-connected' : '')} role="status" aria-live="polite"
      aria-label={busy ? '正在查找设备' : connection ? connection.name + '，电量 ' + connection.battery + '%，设备就绪' : '未连接设备'}>
      <svg viewBox="0 0 240 240" aria-hidden="true"><circle className="ring-track" cx="120" cy="120" r="108"/>
        {connection && !busy && <circle className="ring-progress" cx="120" cy="120" r="108" strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - connection.battery / 100)}/>}</svg>
      <div className="battery-copy" aria-hidden="true">{busy ? <strong className="ring-empty">查找中</strong> : connection ? <>
        <strong className="battery-percent">{connection.battery}%</strong><span className="battery-label">电量</span>
        <span className="device-ready"><Icon name="check" size={22}/>设备就绪</span><span className="device-model">{connection.name}</span>
      </> : <strong className="ring-empty">未连接</strong>}</div>
    </div>
    <div className="home-actions">
      <Button className="home-action brand-button" disabled={busy} onClick={() => { void finder.start() }}>{busy ? '正在查找' : connection || finder.state !== 'idle' ? '重新查找' : '查找设备'}</Button>
      <Button className="home-action secondary-button" data-route="/support" onClick={() => navigate('/support', { state: { from: '/home' } })}>远程协助</Button>
      <Button className="home-action brand-button" data-route="/memories" onClick={() => navigate('/memories', { state: { from: '/home' } })}>日常练习</Button>
      <Button className="home-action secondary-button" data-route="/feedback" onClick={() => navigate('/feedback', { state: { from: '/home' } })}>语音反馈</Button>
    </div>
  </Screen>
}
