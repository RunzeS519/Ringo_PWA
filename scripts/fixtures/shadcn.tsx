import { createRoot } from 'react-dom/client'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import '../../src/shadcn.css'
import '../../src/styles.css'

if (cn('px-2', 'px-4') !== 'px-4') throw new Error('Tailwind class merging failed')
const host = document.getElementById('fixture')!
let clicks = 0
createRoot(host).render(<>
  <Button type="button" className="min-h-12" onClick={() => { host.dataset.clicks = String(++clicks) }}>接入检查</Button>
  <Button disabled>不可用</Button>
  <Button asChild><a href="#shadcn-check">组件链接</a></Button>
</>)
