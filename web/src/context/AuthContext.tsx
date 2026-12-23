// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Identity of the reader, shared with the whole interface. */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { encryptedFileCache } from '../services/encryptedFileCache'
import type { AuthSession } from '../types'

/** What components can read and do about the identity. */
interface AuthContextValue {
  session: AuthSession | null
  isAuthenticated: boolean
  login: (username: string, privateKey: string) => void
  logout: () => void
  /** True while the reader is asked for a key. */
  isAsking: boolean
  setAsking: (asking: boolean) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

/**
 * Holds the private key in memory, and nowhere else.
 *
 * Neither `sessionStorage` nor `localStorage` is used on purpose: both can be read by
 * any script of the page and survive a reload. The price is to enter the key again
 * after a reload, which password managers do well.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)

  const [isAsking, setAsking] = useState(false)

  const login = useCallback((username: string, privateKey: string) => {
    setSession({ username: username.trim(), privateKey: privateKey.trim() })
    setAsking(false)
  }, [])

  const logout = useCallback(() => {
    setSession(null)
    // The cache only holds encrypted files, but the list of what was read is
    // information too, especially on a shared computer.
    void encryptedFileCache.clear()
  }, [])

  // A stable value avoids rendering every consumer again for nothing.
  const value = useMemo(
    () => ({ session, isAuthenticated: session !== null, login, logout, isAsking, setAsking }),
    [session, login, logout, isAsking]
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/**
 * Gives access to the identity.
 *
 * @throws Error when used outside {@link AuthProvider}, which is a programming mistake.
 */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
