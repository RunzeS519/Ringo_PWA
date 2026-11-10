import type { CSSProperties, ReactNode } from 'react'

export type IconName = 'mic' | 'play' | 'stop' | 'share' | 'pair' | 'repeat' | 'audio' | 'home' | 'device' | 'people' | 'volunteer' | 'back' | 'chevron' | 'search' | 'edit' | 'book' | 'memory' | 'cameraOff' | 'micOff' | 'call' | 'requests' | 'settings' | 'bell' | 'check' | 'user' | 'elevator' | 'washer' | 'key'

export function Icon({ name, size = 24, className, style }: { name: IconName; size?: number; className?: string; style?: CSSProperties }) {
  const shapes: Record<IconName, ReactNode> = {
    mic: <><rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v4m-4 0h8"/></>,
    play: <path d="m6 3 15 9-15 9Z"/>,
    stop: <rect x="4" y="4" width="16" height="16" rx="2"/>,
    share: <><path d="M12 15V2m-5 5 5-5 5 5M4 13v8h16v-8"/></>,
    pair: <><path d="m8 8 3-3a5 5 0 0 1 7 7l-2 2M16 16l-3 3a5 5 0 0 1-7-7l2-2m1.5 4.5 5-5" /></>,
    repeat: <><path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6" /></>,
    audio: <><path d="M2 9h5l6-5v16l-6-5H2Z" /><path d="M17 6q9 6 0 12" /></>,
    home: <><path d="m2 11 10-8 10 8M5 10v12h14V10" /></>,
    device: <><rect x="4" y="2" width="16" height="21" rx="3" /><path d="M9 17h6" /></>,
    people: <><circle cx="9" cy="7" r="4" /><circle cx="20" cy="9" r="3" /><path d="M1 22q8-13 16 0m-1-1q5-8 10 0" /></>,
    volunteer: <><circle cx="12" cy="7" r="4" /><path d="M3 23q9-12 18 0M1 10Q-2 1 6-1m17 11Q26 1 18-1" /></>,
    back: <path d="m15 4-8 8 8 8" />,
    chevron: <path d="m9 6 6 6-6 6" />,
    search: <><circle cx="10" cy="10" r="7" /><path d="m15 16 6 6" /></>,
    edit: <><path d="m3 22 2-9L16 2l6 6-11 11ZM13 5l6 6" /></>,
    book: <><path d="M12 3v19M12 6Q5 1 0 4v16q6-3 12 2 6-5 12-2V4q-6-3-12 2" /></>,
    memory: <><rect x="2" y="3" width="20" height="17" rx="3" /><path d="M7 9h10M7 14h7" /></>,
    cameraOff: <><path d="m7 6 2-3h6l2 3" /><rect x="1" y="6" width="22" height="15" rx="3" /><circle cx="12" cy="13.5" r="4" /><path className="slash-gap" d="M-1 2 25 24" /><path d="M-1 2 25 24" /></>,
    micOff: <><rect x="8" y="2" width="8" height="13" rx="4" /><path d="M5 10v3a7 7 0 0 0 14 0v-3m-7 10v4m-4 0h8M2 1l20 24" /></>,
    call: <path d="m6 2 4 7-3 3q3 5 6 6l3-3 7 4-1 4q-1 3-5 2Q3 21 0 8q-1-4 3-5Z" />,
    requests: <path d="M2 3h20v12H12l-5 5v-5H2Z" />,
    settings: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /></>,
    bell: <><path d="M3 17h18l-3-5V7a6 6 0 0 0-12 0v5ZM9 21q3 4 6 0" /></>,
    check: <path d="m3 12 6 6L22 4" />,
    user: <path d="M7 16Q12 4 17 16" />,
    elevator: <><rect x="5" y="1" width="15" height="22" rx="2" /><path d="M12.5 2v20" /></>,
    washer: <><rect x="3" y="1" width="18" height="23" rx="3" /><circle cx="12" cy="14" r="6" /></>,
    key: <><circle cx="8" cy="8" r="6" /><path d="m12 13 10 10m-5-5 3-3" /></>,
  }
  return <svg className={`icon ${className ?? ''}`} style={style} width={size} height={size} viewBox={name === 'cameraOff' ? '-3.3 -3.3 30.6 30.6' : '-2 -2 28 28'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{shapes[name]}</svg>
}
