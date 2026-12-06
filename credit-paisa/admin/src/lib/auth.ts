import { createContext, useContext } from 'react'

import type { Session } from './types'

export interface AuthState {
  session: Session | null
  /** True while a saved token is being checked on first load. */
  restoring: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => void
  can: (perm: string) => boolean
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
