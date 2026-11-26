import { useEffect, useId, useLayoutEffect } from 'react'
import type { ReactNode, Ref } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from './ui/button'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { useTasks } from '../state/Tasks'
import { useSpeech } from '../hooks/useSpeech'

export function ActionButton({ label, detail, icon, to, press, disabled, primary, selected, ref }: {
  label: string; detail?: string; icon: IconName; to?: string; press?: () => void;
  disabled?: boolean; primary?: boolean; selected?: boolean; ref?: Ref<HTMLButtonElement>
}) {
  const navigate = useNavigate(), location = useLocation(), id = useId()
  return <Button ref={ref} type="button" variant={primary ? 'default' : 'outline'} className={'action-button' + (primary ? ' is-primary' : '')}
    aria-label={label} aria-describedby={detail ? id : undefined} aria-disabled={disabled || undefined}
    aria-pressed={selected} data-route={to} onClick={() => {
      if (disabled) return
      press?.()
      if (to) navigate(to, { state: { from: location.pathname } })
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

export function ReadControl() {
  return <Button type="button" className="read-control" aria-label="朗读本页"><Icon name="audio" size={22}/><span>朗读</span></Button>
}

export function Screen({ title, intro, back = '/home', backLabel = '返回首页', brandHeader = false, leading, className = '', children }: {
  title: string; intro?: string; back?: string | null; backLabel?: string; brandHeader?: boolean; leading?: ReactNode; className?: string; children: ReactNode
}) {
  const location = useLocation(), navigate = useNavigate(), speech = useSpeech(), { notify } = useTasks()
  const signature = location.pathname + ':' + title
  useLayoutEffect(() => {
    document.title = title + ' · Ringo'
  }, [title])
  useEffect(() => {
    speech.route('guide.home', signature, title + '。' + (intro ?? ''))
  }, [title, signature, intro, speech.route])
  return <main id="main-content" className={'screen ' + className}>
    <header className="screen-header">
      <h1><Button type="button" variant="ghost" className={brandHeader ? 'brand-title' : 'title-button'} aria-label={title}
        onClick={() => notify('guide.home', 20, 'readout', title)}>{leading}{brandHeader ? <img src="/assets/ringo-logo.png" alt=""/> : title}</Button></h1>
      <ReadControl/>
    </header>
    {back && <div className="screen-back"><ActionButton label={backLabel} icon="back" press={() => {
      if (location.state?.from === back) navigate(-1)
      else navigate(back, { replace: true })
    }}/></div>}
    {intro && <ReadButton text={intro}/>}
    <div className="screen-content">{children}</div>
  </main>
}
