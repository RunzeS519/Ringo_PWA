export type DeviceConnection = { name: string; source: 'hardware' }
export type FindResult = DeviceConnection | 'not-found' | 'unavailable'
export type FinderState = 'idle' | 'searching' | 'found' | 'not-found' | 'unavailable' | 'cancelled' | 'error'
export interface DeviceFinderService {
  readonly available: boolean
  find(signal: AbortSignal): Promise<FindResult>
}

const apiUrl = (import.meta.env.VITE_DEVICE_API_URL as string | undefined)?.replace(/\/+$/, '')
export const deviceService: DeviceFinderService = {
  available: !!apiUrl,
  async find(signal) {
    if (!apiUrl) return 'unavailable'
    const response = await fetch(`${apiUrl}/device`, { signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`Device service returned ${response.status}`)
    const result: unknown = await response.json()
    if (typeof result !== 'object' || result === null || !('online' in result)) throw new Error('Invalid device response')
    if (result.online === false) return 'not-found'
    if (result.online !== true || !('name' in result) || typeof result.name !== 'string' ||
        !/^Ringo-[0-9A-F]{4}$/.test(result.name)) throw new Error('Invalid device identity')
    return { name: result.name, source: 'hardware' }
  },
}

export class DeviceSearchController {
  connection: DeviceConnection | null = null
  state: FinderState
  private abort: AbortController | null = null
  private revision = 0
  private snapshotRevision = 0
  private listeners = new Set<() => void>()

  constructor(private service: DeviceFinderService, private event: (state: FinderState) => void) {
    this.state = service.available ? 'idle' : 'unavailable'
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  snapshot = () => this.snapshotRevision
  private update(state: FinderState) {
    this.state = state
    this.snapshotRevision++
    this.listeners.forEach(listener => listener())
    this.event(state)
  }
  private async probe(controller: AbortController): Promise<FindResult> {
    const timeout = setTimeout(() => controller.abort(), 3500)
    try { return await this.service.find(controller.signal) }
    finally { clearTimeout(timeout) }
  }
  start = async () => {
    if (this.state === 'searching') return
    if (!this.service.available) { this.update('unavailable'); return }
    this.abort?.abort()
    const id = ++this.revision
    const controller = new AbortController()
    this.abort = controller
    this.connection = null
    this.update('searching')
    try {
      const result = await this.probe(controller)
      if (id !== this.revision) return
      if (typeof result === 'object') {
        this.connection = result
        this.update('found')
      } else {
        this.connection = null
        this.update(result)
      }
    } catch {
      if (id !== this.revision) return
      this.connection = null
      this.update(this.service.available ? 'error' : 'unavailable')
    }
  }
  refresh = async () => {
    if (!this.connection || this.state === 'searching') return
    const id = ++this.revision
    this.abort?.abort()
    const controller = new AbortController()
    this.abort = controller
    try {
      const result = await this.probe(controller)
      if (id !== this.revision) return
      if (typeof result === 'object' && result.name === this.connection.name) return
      this.connection = null
      this.update('not-found')
    } catch {
      if (id !== this.revision) return
      this.connection = null
      this.update('error')
    }
  }
  cancel = () => {
    if (this.state !== 'searching') return
    ++this.revision
    this.abort?.abort()
    this.update('cancelled')
  }
  dispose = () => {
    ++this.revision
    this.abort?.abort()
    this.listeners.clear()
  }
}
