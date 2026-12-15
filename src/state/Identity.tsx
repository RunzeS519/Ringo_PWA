import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'

type Identity = 'user' | 'trusted'
const KEY = 'ringo.identity.session.v1'
function initialIdentity(): Identity | null {
  try { const value = sessionStorage.getItem(KEY); return value === 'user' || value === 'trusted' ? value : null } catch { return null }
}
const Context = createContext<{ identity: Identity | null; choose: (value: Identity) => void } | null>(null)
export function IdentityProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState(initialIdentity)
  function choose(value: Identity) {
    setIdentity(value)
    try { sessionStorage.setItem(KEY, value) } catch { /* The current tab still works without storage. */ }
  }
  return <Context.Provider value={{ identity, choose }}>{children}</Context.Provider>
}
export function useIdentity() {
  const value = useContext(Context)
  if (!value) throw new Error('IdentityProvider required')
  return value
}
