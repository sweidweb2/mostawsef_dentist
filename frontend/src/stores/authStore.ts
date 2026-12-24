import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { queryClient } from '@/lib/query'
import { bindAuthSession } from '@/services/api'
import type { AuthTokens, AuthUser } from '@/services/auth'
import * as authApi from '@/services/auth'

/** localStorage key of the persisted session (shared by every tab). */
const AUTH_STORAGE_KEY = 'my-app-auth'

type AuthState = {
  user: AuthUser | null
  /** In memory only — never persisted. The refresh token is an httpOnly cookie. */
  tokens: AuthTokens | null
  isHydrated: boolean
  setHydrated: (value: boolean) => void
  setTokens: (tokens: AuthTokens) => void
  clearSession: () => void
  login: (email: string, password: string) => Promise<void>
  register: (input: {
    email: string
    password: string
    firstName?: string
    lastName?: string
  }) => Promise<void>
  /** First launch: creates the admin account; resolves with the one-time recovery code. */
  setupOwner: (password: string) => Promise<string>
  /** Forgotten password; resolves with the new recovery code. */
  recoverPassword: (input: {
    email: string
    recoveryCode: string
    newPassword: string
  }) => Promise<string>
  changePassword: (input: { currentPassword: string; newPassword: string }) => Promise<void>
  logout: () => Promise<void>
}

/** What is saved in localStorage: only who is signed in — never a token. */
type PersistedAuth = { user: AuthUser | null }

/**
 * Client auth session only — not an API cache.
 * Persists only the user (see `partialize`). After a reload the first API call gets a 401 and
 * renews the access token from the refresh cookie.
 */
export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      tokens: null,
      isHydrated: false,
      setHydrated: (value) => set({ isHydrated: value }),
      setTokens: (tokens) => set({ tokens }),
      clearSession: () => set({ user: null, tokens: null }),
      async login(email, password) {
        const result = await authApi.login(email, password)
        set({ user: result.user, tokens: result.tokens })
      },
      async register(input) {
        const result = await authApi.register(input)
        set({ user: result.user, tokens: result.tokens })
      },
      async setupOwner(password) {
        const result = await authApi.setupOwner(password)
        set({ user: result.user, tokens: result.tokens })
        return result.recoveryCode
      },
      async recoverPassword(input) {
        const result = await authApi.recoverPassword(input)
        set({ user: result.user, tokens: result.tokens })
        return result.recoveryCode
      },
      async changePassword(input) {
        const result = await authApi.changePassword(input)
        set({ tokens: result.tokens })
      },
      async logout() {
        try {
          if (get().user) {
            await authApi.logout()
          }
        } finally {
          set({ user: null, tokens: null })
        }
      },
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state): PersistedAuth => ({ user: state.user }),
      // v0 also saved the tokens: drop them (the rewrite after migrating scrubs localStorage).
      version: 1,
      migrate: (persisted) => ({ user: (persisted as Partial<PersistedAuth>)?.user ?? null }),
      // Adopting another tab's session: a different (or no) user invalidates this tab's token.
      merge: (persisted, current) => {
        const user = (persisted as Partial<PersistedAuth> | undefined)?.user ?? null
        const sameUser = user !== null && user.id === current.user?.id
        return { ...current, user, tokens: sameUser ? current.tokens : null }
      },
      // Hydration from localStorage runs synchronously inside `create()`, before
      // `useAuthStore` is assigned — so use the store passed in, not `useAuthStore`.
      onRehydrateStorage: (store) => (_state, error) => {
        if (error) {
          console.warn('auth rehydrate failed', error)
        }
        store.setHydrated(true)
      },
    },
  ),
)

bindAuthSession({
  getAccessToken: () => useAuthStore.getState().tokens?.accessToken,
  hasSession: () => useAuthStore.getState().user !== null,
  setTokens: (tokens) => useAuthStore.getState().setTokens(tokens),
  clearSession: () => useAuthStore.getState().clearSession(),
  // Another tab may have signed out since this tab loaded the session.
  syncFromStorage: () => useAuthStore.persist.rehydrate(),
})

// When a session ends (sign-out, failed refresh, or sign-out in another tab), drop every cached
// API response from memory so nothing from it stays on screen or is shown to the next user.
useAuthStore.subscribe((state, previous) => {
  if (previous.user && !state.user) queryClient.clear()
})

if (typeof window !== 'undefined') {
  // Another tab signed out or signed in: adopt its session right away
  // (signed out → the portal layout sends this tab to sign-in too).
  window.addEventListener('storage', (event) => {
    if (event.key === AUTH_STORAGE_KEY || event.key === null) {
      void useAuthStore.persist.rehydrate()
    }
  })

  queueMicrotask(() => {
    if (!useAuthStore.getState().isHydrated) {
      useAuthStore.setState({ isHydrated: true })
    }
  })
}
