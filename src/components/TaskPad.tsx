import { useId, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { useTasks } from '../state/Tasks'
import { useSpeech } from '../hooks/useSpeech'

export type PadAction = {
  label: string; icon: IconName; detail?: string; to?: string; press?: () => void;
  disabled?: boolean; media?: ReactNode
}
const places = ['左上', '右上', '左下', '右下']
const mapOf = (actions: PadAction[]) => actions.map((action, index) => places[index] + action.label).join('，') + '。'

export function Surface({ title, intro, actions, focusLast = false, home = false }: {
  title: string; intro?: string; actions: [PadAction, PadAction, PadAction, PadAction]; focusLast?: boolean; home?: boolean
}) {
  const location = useLocation(), speech = useSpeech()
  const heading = useRef<HTMLHeadingElement>(null), grid = useRef<HTMLDivElement>(null), guideId = useId()
  const signature = location.key + ':' + title
  const guide = title + '。' + (intro ?? '') + mapOf(actions)
  useLayoutEffect(() => {
    document.title = title + ' · Ringo'
    const target = focusLast ? grid.current?.lastElementChild as HTMLElement : heading.current
    target?.focus({ preventScroll: true })
  }, [signature])
  useLayoutEffect(() => { speech.route('guide.home', signature, guide) }, [signature, guide, speech.route])
  return <main id="main-content" className={'pad-screen' + (home ? ' pad-home' : '')}>
    <h1 className="sr-only" tabIndex={-1} ref={heading} aria-describedby={guideId}>{title}</h1>
    <p id={guideId} className="sr-only">{intro}{mapOf(actions)}</p>
    <div ref={grid} className="pad-grid" aria-label={title} role="group">
      {actions.map((action, index) => {
        const detailId = guideId + index
        const body = <>
          <span className="pad-meta" aria-hidden="true"><i className={'map-mark mark-' + index}/>{places[index]}{home && index === 0 && <img className="pad-brand" alt="" src="/assets/ringo-logo.png"/>}</span>
          <span className="pad-body">
            {index === 0 && <span className="pad-context">{title}</span>}
            <span className="pad-glyph"><Icon name={action.icon} size={54}/></span>
            <strong>{action.label}</strong>
            {action.detail && <span className="pad-detail" id={detailId}>{action.detail}</span>}
          </span>
          {action.media}
        </>
        const props = { className: 'pad-cell', 'aria-label': action.label + '，' + places[index],
          'aria-describedby': action.detail ? detailId : undefined }
        return action.to ? <Link key={index} {...props} to={action.to} onClick={e => {
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) action.press?.()
        }}>{body}</Link> : <button key={index} type="button" {...props} aria-disabled={action.disabled || undefined}
          onClick={() => { if (!action.disabled) action.press?.() }}>{body}</button>
      })}
    </div>
  </main>
}

export function TaskPad({ title, intro, first, second, back = '/home', backLabel, onHelp, exitDetail }: {
  title: string; intro: string; first: PadAction; second: PadAction; back?: string; backLabel?: string; onHelp?: () => void; exitDetail?: string
}) {
  const [query, setQuery] = useSearchParams(), navigate = useNavigate(), location = useLocation()
  const help = query.get('guide') === '1', previousHelp = useRef(help)
  const restore = previousHelp.current && !help
  useLayoutEffect(() => { previousHelp.current = help }, [help])
  function openGuide() {
    onHelp?.(); const next = new URLSearchParams(query); next.set('guide','1'); setQuery(next, {state:{openedGuide:true}})
  }
  function closeGuide() {
    if (location.state?.openedGuide) { navigate(-1); return }
    const next = new URLSearchParams(query); next.delete('guide'); setQuery(next, {replace:true})
  }
  const speech = useSpeech(), { notify } = useTasks()
  const actions: [PadAction, PadAction, PadAction, PadAction] = [
    first, second, { label: backLabel ?? (back === '/home' ? '返回首页' : '返回上一步'), icon: 'back', to: back, detail: exitDetail },
    { label: '位置与语音', icon: 'audio', detail: exitDetail, press: openGuide },
  ]
  if (help) return <Surface title="位置与语音" intro={intro} actions={[
    { label: '重听位置', detail: title, icon: 'repeat', press: () => notify('guide.home', 20, 'pad-help', title + '。' + intro + mapOf(actions)) },
    { label: speech.active ? '使用系统读屏' : '启用 Ringo 语音', detail: speech.error ? '语音暂不可用，可使用系统读屏' : speech.active ? '当前使用 Ringo 引导' : '网页当前静音', icon: 'audio', press: speech.active ? speech.disable : speech.activate },
    { label: '返回任务', detail: title, icon: 'back', press: closeGuide },
    { label: '选择身份', icon: 'people', to: '/welcome' },
  ]}/>
  return <Surface title={title} intro={intro} actions={actions} focusLast={restore}/>
}
