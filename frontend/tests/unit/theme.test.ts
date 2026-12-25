import { beforeEach, describe, expect, it } from 'vitest'

import { applyTheme, DEFAULT_THEME, isTheme, THEME_STORAGE_KEY, themeScheme } from '@/lib/theme'
import { useThemeStore } from '@/stores/themeStore'

describe('theme', () => {
  it('knows the three themes and rejects anything else', () => {
    expect(isTheme('soft-dark')).toBe(true)
    expect(isTheme('warm-light')).toBe(true)
    expect(isTheme('pure-black')).toBe(true)
    expect(isTheme('dark')).toBe(false)
    expect(isTheme(undefined)).toBe(false)
  })

  it('only warm light is a light scheme', () => {
    expect(themeScheme('warm-light')).toBe('light')
    expect(themeScheme('soft-dark')).toBe('dark')
    expect(themeScheme('pure-black')).toBe('dark')
  })

  it('puts the theme on <html data-theme>', () => {
    applyTheme('pure-black')
    expect(document.documentElement.dataset.theme).toBe('pure-black')
  })
})

describe('themeStore', () => {
  beforeEach(() => {
    localStorage.clear()
    useThemeStore.setState({ theme: DEFAULT_THEME })
  })

  it('defaults to soft dark and saves the choice on this computer', () => {
    expect(useThemeStore.getState().theme).toBe('soft-dark')
    useThemeStore.getState().setTheme('warm-light')
    const saved = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? 'null') as {
      state: { theme: string }
    }
    expect(saved.state.theme).toBe('warm-light')
  })

  it('ignores an unknown saved value', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state: { theme: 'neon' } }))
    await useThemeStore.persist.rehydrate()
    expect(useThemeStore.getState().theme).toBe('soft-dark')
  })
})
