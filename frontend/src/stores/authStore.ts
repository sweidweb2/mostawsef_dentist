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
  logout: () => Promise<void>
}

/**
 * Client auth session only — not an API cache.
 * Persists only user + tokens (see `partialize`).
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
      async logout() {
        const refreshToken = get().tokens?.refreshToken
        try {
          if (refreshToken) {
            await authApi.logout(refreshToken)
          }
        } finally {
          set({ user: null, tokens: null })
        }
      },
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state) => ({
        user: state.user,
        tokens: state.tokens,
      }),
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
  getRefreshToken: () => useAuthStore.getState().tokens?.refreshToken,
  setTokens: (tokens) => useAuthStore.getState().setTokens(tokens),
  clearSession: () => useAuthStore.getState().clearSession(),
  // Another tab may have rotated the refresh token in localStorage since this tab loaded it.
  syncFromStorage: () => useAuthStore.persist.rehydrate(),
})

// When a session ends (sign-out, failed refresh, or sign-out in another tab), drop every cached
// API response from memory so nothing from it stays on screen or is shown to the next user.
useAuthStore.subscribe((state, previous) => {
  if (previous.user && !state.user) queryClient.clear()
})

if (typeof window !== 'undefined') {
  // Another tab signed out, signed in, or rotated the tokens: adopt its session right away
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
