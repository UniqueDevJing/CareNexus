import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import type { ViewScope } from '../../app/evidence/types'
import { canSee } from '../../app/evidence/roleScope'
import type { ScopeKey } from '../../app/evidence/roleScope'

const ScopeContext = createContext<ViewScope>('PATIENT')

export function RoleScopeGate({ scope, children }: { scope: ViewScope; children: ReactNode }) {
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>
}

export function useScope() {
  const scope = useContext(ScopeContext)
  return { scope, see: (key: ScopeKey) => canSee(scope, key) }
}
