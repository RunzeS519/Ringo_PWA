import { useId, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from './ui/button'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { useTasks } from '../state/Tasks'
import { useSpeech } from '../hooks/useSpeech'

export function ActionButton({ label, detail, icon, to, press, disabled, primary, selected }: {
  label: string; detail?: string; icon: IconName; to?: string; press?: () => void;
  disabled?: boolean; primary?: boolean; selected?: boolean
}) {
  const navigate = useNavigate(), id = useId()
  return <Button type="button" variant={primary ? 'default' : 'outline'} className={'action-button' + (primary ? ' is-primary' : '')}
    aria-label={label} aria-describedby={detail ? id : undefined} aria-disabled={disabled || undefined}
    aria-pressed={selected} data-route={to} onClick={() => {
      if (disabled) return
      press?.(); if (to) navigate(to)
    }}>
    <span className="action-icon"><Icon name={icon} size={26}/></span>
    <span className="action-copy"><strong>{label}</strong>{detail && <span id={id}>{detail}</span>}</span>
    {to && <Icon className="action-arrow" name="chevron" size={20}/>}
  </Button>
}

export function ReadButton({ text, label }: { text: string; label?: string }) {
  const { notify } = useTasks()
  return <Button type="button" variant="ghost" className="read-button" onClick={() => notify('guide.home', 20, 'readout', text)}>
    <Icon name="audio" size={20}/><span>{label && <strong>{label}</strong>}{text}</span>
  </Button>
}

export function Screen({ title, intro, back = '/home', children }: {
  title: string; intro?: string; back?: string | null; children: ReactNode
}) {
  const location = useLocation(), speech = useSpeech(), { notify } = useTasks()
  const heading = useRef<HTMLButtonElement>(null)
  // Changing an inline choice must not steal focus from the selected button.
  const signature = location.pathname + ':' + title
  useLayoutEffect(() => {
    document.title = title + ' · Ringo'
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [signature])
  useLayoutEffect(() => { speech.route('guide.home', signature, title + '。' + (intro ?? '')) }, [signature, intro, speech.route, location.key])
  return <main id="main-content" className="screen">
    <header className="screen-header">
      <h1><Button ref={heading} type="button" variant="ghost" className="title-button"
        onClick={() => notify('guide.home', 20, 'readout', title)}>{title}</Button></h1>
      {back === null && <img className="brand-mark" src="/assets/ringo-logo.png" alt=""/>}
    </header>
    {intro && <ReadButton text={intro}/>}
    <div className="screen-content">{children}</div>
    {back && <div className="screen-footer"><ActionButton label={back === '/home' ? '返回首页' : '返回请求协助'} icon="back" to={back}/></div>}
  </main>
}
