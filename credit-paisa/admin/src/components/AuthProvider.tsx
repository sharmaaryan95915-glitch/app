import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, onUnauthorized, tokenStore } from '../lib/api'
import { AuthContext, type AuthState } from '../lib/auth'
import type { Session } from '../lib/types'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [restoring, setRestoring] = useState(() => tokenStore.get() !== null)

  const logout = useCallback(() => {
    tokenStore.clear()
    setSession(null)
    queryClient.clear()
  }, [queryClient])

  useEffect(() => {
    onUnauthorized(() => {
      setSession(null)
      queryClient.clear()
    })
    if (!tokenStore.get()) return
    api
      .get<Session>('/me')
      .then(setSession, () => tokenStore.clear())
      .finally(() => setRestoring(false))
  }, [queryClient])

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<Session & { token: string }>('/auth/login', { email, password })
    tokenStore.set(res.token)
    setSession({ staff: res.staff, permissions: res.permissions })
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      session,
      restoring,
      login,
      logout,
      can: (perm: string) => session?.permissions.includes(perm) ?? false,
    }),
    [session, restoring, login, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
