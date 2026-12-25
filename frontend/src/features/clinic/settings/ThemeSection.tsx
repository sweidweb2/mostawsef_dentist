import { cn } from 'cn'
import { Check } from 'lucide-react'

import { CardContent } from '@/components/ui/card'
import { useI18n } from '@/i18n'
import { type Theme, THEMES } from '@/lib/theme'
import { useThemeStore } from '@/stores/themeStore'

import { SettingsSection } from './SettingsSection'

/**
 * A miniature of the app in one theme. `data-theme` on the wrapper loads that theme's palette
 * (`src/index.css`) for this box only, so each preview shows its own colours whatever is active.
 */
function ThemePreview({ theme }: { theme: Theme }) {
  return (
    <div
      aria-hidden
      data-theme={theme}
      className="flex h-20 overflow-hidden rounded-md border border-(--border-subtle) bg-(--bg-base)"
    >
      <div className="flex w-1/4 flex-col gap-1.5 border-e border-(--border-subtle) bg-(--bg-surface) p-2">
        <span className="h-1.5 w-full rounded-full bg-(--accent-primary)" />
        <span className="h-1.5 w-3/4 rounded-full bg-(--text-muted)" />
        <span className="h-1.5 w-3/4 rounded-full bg-(--text-muted)" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-2">
        <span className="h-2 w-1/2 rounded-full bg-(--text-primary)" />
        <span className="h-1.5 w-3/4 rounded-full bg-(--text-secondary)" />
        <div className="mt-auto flex gap-1">
          <span className="size-2.5 rounded-full bg-(--action-success)" />
          <span className="size-2.5 rounded-full bg-(--action-warning)" />
          <span className="size-2.5 rounded-full bg-(--action-error)" />
          <span className="ms-auto h-2.5 w-6 rounded-full bg-(--accent-primary)" />
        </div>
      </div>
    </div>
  )
}

/** Clinic Settings · Appearance: the app's colour theme (soft dark, warm light, pure black). */
export function ThemeSection() {
  const { t } = useI18n()
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)

  return (
    <SettingsSection
      id="theme"
      title={t('settings.theme.title')}
      description={t('settings.theme.description')}
    >
      <CardContent>
        <div
          role="radiogroup"
          aria-label={t('settings.theme.label')}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          {THEMES.map((option) => {
            const isActive = option === theme
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => setTheme(option)}
                className={cn(
                  'flex flex-col gap-2 rounded-lg border p-2 text-start transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                  isActive
                    ? 'border-primary ring-1 ring-primary'
                    : 'border-border hover:bg-accent',
                )}
              >
                <ThemePreview theme={option} />
                <span className="flex items-start gap-2 px-1">
                  <span className="flex flex-1 flex-col">
                    <span className="text-sm font-medium">{t(`settings.theme.${option}`)}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(`settings.theme.hint.${option}`)}
                    </span>
                  </span>
                  {isActive ? (
                    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>
      </CardContent>
    </SettingsSection>
  )
}
