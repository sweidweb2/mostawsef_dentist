import { cn } from 'cn'
import { Languages } from 'lucide-react'

import { CardContent } from '@/components/ui/card'
import { type Locale, useI18n } from '@/i18n'
import { useLocaleStore } from '@/stores/localeStore'

import { SettingsSection } from './SettingsSection'

/** Each option is written in its own language, so it can be found whatever is on screen. */
const OPTIONS: readonly { locale: Locale; key: 'english' | 'arabic' }[] = [
  { locale: 'en', key: 'english' },
  { locale: 'ar', key: 'arabic' },
]

/** Clinic language: English (left to right) or Arabic (right to left). Clinic screens only. */
export function LanguageSection() {
  const { t } = useI18n()
  const locale = useLocaleStore((s) => s.clinicLocale)
  const setLocale = useLocaleStore((s) => s.setClinicLocale)

  return (
    <SettingsSection
      id="language"
      title={t('settings.language.title')}
      description={t('settings.language.description')}
    >
      <CardContent>
        <div
          role="radiogroup"
          aria-label={t('settings.language.label')}
          className="inline-flex items-center gap-1 rounded-lg border border-input p-1"
        >
          <Languages aria-hidden className="mx-1.5 size-4 text-muted-foreground" />
          {OPTIONS.map((option) => {
            const isActive = option.locale === locale
            return (
              <button
                key={option.locale}
                type="button"
                role="radio"
                aria-checked={isActive}
                lang={option.locale}
                dir={option.locale === 'ar' ? 'rtl' : 'ltr'}
                onClick={() => setLocale(option.locale)}
                className={cn(
                  'h-7 min-w-20 rounded-md px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {t(`settings.language.${option.key}`)}
              </button>
            )
          })}
        </div>
      </CardContent>
    </SettingsSection>
  )
}
