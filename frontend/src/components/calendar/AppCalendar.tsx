import '@fullcalendar/react/skeleton.css'
import './theme/palette.css'

import { forwardRef } from 'react'
import { type CalendarOptions, type CalendarRef } from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import listPlugin from '@fullcalendar/react/list'
import timeGridPlugin from '@fullcalendar/react/timegrid'

import { EventCalendar } from './theme/EventCalendar'

const DEFAULT_PLUGINS = [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]

export type AppCalendarProps = CalendarOptions & { id?: string }

/**
 * The app's FullCalendar (v7): the forked Forma theme (`theme/`, mapped onto the shadcn tokens)
 * plus the free view/interaction plugins. Features pass events and handlers as normal
 * FullCalendar options; `plugins` replaces the defaults when given.
 */
export const AppCalendar = forwardRef<CalendarRef, AppCalendarProps>(function AppCalendar(
  { plugins = DEFAULT_PLUGINS, ...options },
  ref,
) {
  return <EventCalendar ref={ref} plugins={plugins} {...options} />
})
