import '@fullcalendar/react/skeleton.css'
import './theme/palette.css'

import { forwardRef } from 'react'
import { type CalendarOptions, type CalendarRef } from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import listPlugin from '@fullcalendar/react/list'
import arLocale from '@fullcalendar/react/locales/ar'
import timeGridPlugin from '@fullcalendar/react/timegrid'

import { type Locale, LOCALES, useI18n } from '@/i18n'

import { EventCalendar } from './theme/EventCalendar'

const DEFAULT_PLUGINS = [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]

/**
 * FullCalendar locale per app language. The code is our `Intl` tag, so the calendar formats
 * numbers like the rest of the app (Latin digits in Arabic); the Arabic locale also sets RTL and
 * Saturday as the first day of the week.
 */
const CALENDAR_LOCALES: Record<Locale, CalendarOptions['locale']> = {
  en: LOCALES.en.intl,
  ar: { ...arLocale, code: LOCALES.ar.intl },
}

export type AppCalendarProps = CalendarOptions & { id?: string }

/**
 * The app's FullCalendar (v7): the forked Forma theme (`theme/`, mapped onto the shadcn tokens)
 * plus the free view/interaction plugins, in the language and direction of where it renders.
 * Features pass events and handlers as normal FullCalendar options; `plugins` replaces the
 * defaults when given.
 */
export const AppCalendar = forwardRef<CalendarRef, AppCalendarProps>(function AppCalendar(
  { plugins = DEFAULT_PLUGINS, ...options },
  ref,
) {
  const { locale, dir } = useI18n()
  return (
    <EventCalendar
      ref={ref}
      plugins={plugins}
      locale={CALENDAR_LOCALES[locale]}
      direction={dir}
      {...options}
    />
  )
})
