import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { bindAuthSession } from '@/services/api'
import type { AuthTokens, AuthUser } from '@/services/auth'
import * as authApi from '@/services/auth'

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
      name: 'my-app-auth',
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

if (typeof window !== 'undefined') {
  queueMicrotask(() => {
    if (!useAuthStore.getState().isHydrated) {
      useAuthStore.setState({ isHydrated: true })
    }
  })
}
