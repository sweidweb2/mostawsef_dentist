import { cn } from 'cn'
import { Link } from 'react-router-dom'

import { useI18n } from '@/i18n'

import { SETTINGS_GROUPS, type SettingsGroupId } from './settingsGroups'

type SettingsNavProps = { active: SettingsGroupId }

/**
 * The Settings groups as a card at the page's start side (wide screens), each with a short hint,
 * or a row of scrollable pills above the content (narrow screens). Links, so a group can be
 * opened directly and the back button returns to the previous one.
 */
export function SettingsNav({ active }: SettingsNavProps) {
  const { t } = useI18n()

  return (
    <nav
      aria-label={t('settings.groups.label')}
      className="-mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:sticky lg:top-6 lg:mx-0 lg:self-start lg:overflow-visible lg:px-0"
    >
      <ul className="flex gap-2 lg:flex-col lg:gap-1 lg:rounded-xl lg:bg-card lg:p-2 lg:ring-1 lg:ring-foreground/10">
        {SETTINGS_GROUPS.map(({ id, icon: Icon }) => {
          const isActive = id === active
          return (
            <li key={id} className="shrink-0">
              <Link
                to={{ search: `?section=${id}` }}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'group/item flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap ring-1 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                  'lg:items-start lg:gap-3 lg:rounded-lg lg:px-3 lg:py-2.5 lg:whitespace-normal lg:ring-0',
                  isActive
                    ? 'bg-primary/10 text-foreground ring-primary/30'
                    : 'text-muted-foreground ring-foreground/10 hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon
                  aria-hidden
                  className={cn(
                    'size-4 shrink-0 lg:mt-0.5',
                    isActive
                      ? 'text-primary'
                      : 'text-muted-foreground group-hover/item:text-foreground',
                  )}
                />
                <span className="flex flex-col gap-0.5">
                  <span>{t(`settings.groups.${id}.title`)}</span>
                  <span className="hidden text-xs font-normal text-muted-foreground lg:block">
                    {t(`settings.groups.${id}.hint`)}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
