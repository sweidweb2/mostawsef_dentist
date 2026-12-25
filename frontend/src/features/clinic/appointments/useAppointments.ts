import { useCallback, useEffect, useRef, useState } from 'react'

import { useI18n } from '@/i18n'
import { ApiError } from '@/services/api'
import {
  type Appointment,
  createAppointment,
  type CreateAppointmentInput,
  deleteAppointment,
  listAppointments,
  updateAppointment,
  type UpdateAppointmentInput,
} from '@/services/appointments'
import { useAuthStore } from '@/stores/authStore'

import { takePrefetched } from './prefetch'
import { mergeSlot, resolveStatus } from './status'

/** An appointment on screen; `optimistic` while the server hasn't confirmed the latest change. */
export type CalendarAppointment = Appointment & { optimistic?: boolean }

export type DateRange = { from: string; to: string }

/** Names shown optimistically when the patient / doctor changes (the server echoes the real ones). */
export type AppointmentDisplay = {
  patient?: Appointment['patient']
  doctor?: Appointment['doctor']
}

/**
 * Background reload while the calendar is open, matching the server's 30-minute appointment sweep
 * (PENDING → COMPLETED once a visit's end has passed). Each list call also runs that sweep.
 */
export const APPOINTMENTS_REFRESH_MS = 30 * 60 * 1000

const TEMP_PREFIX = 'tmp-'
export const isTempId = (id: string) => id.startsWith(TEMP_PREFIX)

/**
 * The last server answer per visible range, kept across visits to the calendar: going back to a
 * week (or to the page) shows it at once, then reloads it in the background unless it is only
 * seconds old. Any change made from the calendar clears it, so a cached week never hides an edit.
 */
const rangeCache = new Map<string, { data: Appointment[]; at: number }>()
/** Ranges kept (oldest dropped first) — a few weeks of back-and-forth. */
const RANGE_CACHE_LIMIT = 12
/** A cached range younger than this is shown without reloading. */
export const RANGE_FRESH_MS = 30_000
/** Bumped by every clear, so a load started before a change doesn't cache pre-change data. */
let cacheEpoch = 0

const cacheKey = (range: DateRange) => `${range.from}/${range.to}`

function rememberRange(range: DateRange, data: Appointment[]) {
  const key = cacheKey(range)
  rangeCache.delete(key)
  rangeCache.set(key, { data, at: Date.now() })
  if (rangeCache.size > RANGE_CACHE_LIMIT) rangeCache.delete(rangeCache.keys().next().value!)
}

/** Drops every cached range (after a change; tests reset it between cases). */
export function clearAppointmentsCache() {
  rangeCache.clear()
  cacheEpoch++
}

// Signing out drops every cached API response (the query cache) so none of it reaches the next
// user; this cache lives outside it, so it goes too.
useAuthStore.subscribe((state, previous) => {
  if (previous.user && !state.user) clearAppointmentsCache()
})

/**
 * Appointments of the visible range + optimistic create / update / delete.
 *
 * Every mutation changes the screen first (status included, via the same rule as the server),
 * then calls the API: success swaps in the server's copy, failure rolls back only that
 * appointment to its last confirmed version and shows a toast.
 * Per-appointment op counters make sure a slow, older response never overwrites a newer change,
 * and a range reload never drops changes still in flight.
 */
export function useAppointments() {
  const { toastError } = useI18n()
  const [items, setItems] = useState<CalendarAppointment[]>([])
  const [range, setRange] = useState<DateRange | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  // Synchronous mirror of `items`, so back-to-back mutations see each other's changes.
  const itemsRef = useRef<CalendarAppointment[]>([])
  /** Last version the server confirmed, per id (rollback target). */
  const confirmed = useRef(new Map<string, Appointment>())
  /** Latest op number per id; only the latest op may write its result. */
  const latestOp = useRef(new Map<string, number>())
  /** In-flight op count per id (a reload keeps the local copy of these). */
  const inFlight = useRef(new Map<string, number>())
  const deleting = useRef(new Set<string>())
  const seq = useRef(0)
  const loadTicket = useRef(0)
  /** True while the latest range load is in flight. */
  const loading = useRef(false)

  const commit = useCallback((update: (list: CalendarAppointment[]) => CalendarAppointment[]) => {
    itemsRef.current = update(itemsRef.current)
    setItems(itemsRef.current)
  }, [])

  const begin = (id: string) => {
    const op = ++seq.current
    latestOp.current.set(id, op)
    inFlight.current.set(id, (inFlight.current.get(id) ?? 0) + 1)
    return op
  }
  const end = (id: string) => {
    const left = (inFlight.current.get(id) ?? 1) - 1
    if (left > 0) inFlight.current.set(id, left)
    else inFlight.current.delete(id)
  }
  const isLatest = (id: string, op: number) => latestOp.current.get(id) === op

  const replaceItem = (id: string, next: CalendarAppointment) =>
    commit((list) => list.map((a) => (a.id === id ? next : a)))

  /** Puts a server answer for the range on screen, keeping local changes still in flight. */
  const show = useCallback(
    (data: Appointment[]) => {
      for (const a of data) confirmed.current.set(a.id, a)
      commit((current) => {
        const local = new Map(current.map((a) => [a.id, a]))
        const fetchedIds = new Set(data.map((a) => a.id))
        const merged = data
          .filter((a) => !deleting.current.has(a.id))
          .map((a) => (inFlight.current.has(a.id) ? (local.get(a.id) ?? a) : a))
        // Keep unconfirmed creates and in-flight edits that this range didn't return.
        const pendingLocal = current.filter(
          (a) => !fetchedIds.has(a.id) && (isTempId(a.id) || inFlight.current.has(a.id)),
        )
        return [...merged, ...pendingLocal]
      })
    },
    [commit],
  )

  const load = useCallback(
    /**
     * `silent`: background refresh — no loading state, and a failure keeps the current data.
     * `force`: skip the range cache (timed refresh, "Try again").
     */
    async (target: DateRange, { silent = false, force = false } = {}) => {
      // A background refresh never supersedes a load already on its way.
      if (silent && loading.current) return
      const ticket = ++loadTicket.current

      // A range seen before shows at once; a fresh one needs no request at all.
      const cached = force ? undefined : rangeCache.get(cacheKey(target))
      const fromCache = cached !== undefined
      if (cached) {
        show(cached.data)
        setStatus('ready')
        if (Date.now() - cached.at < RANGE_FRESH_MS) {
          loading.current = false
          return
        }
        silent = true
      }

      loading.current = true
      if (!silent) setStatus('loading')
      const epoch = cacheEpoch
      try {
        const data = await (takePrefetched(target) ?? listAppointments(target))
        if (epoch === cacheEpoch) rememberRange(target, data)
        if (ticket !== loadTicket.current) return
        show(data)
        setStatus('ready')
      } catch (error) {
        if (ticket !== loadTicket.current) return
        // A week shown from the cache stays on screen, but the user is told it may be out of date.
        if (fromCache) toastError(error, 'appointments.toast.loadFailed')
        if (silent) return
        setStatus('error')
        toastError(error, 'appointments.toast.loadFailed')
      } finally {
        if (ticket === loadTicket.current) loading.current = false
      }
    },
    [show, toastError],
  )

  useEffect(() => {
    if (range) void load(range)
  }, [range, load])

  useEffect(() => {
    if (!range) return
    const timer = setInterval(
      () => void load(range, { silent: true, force: true }),
      APPOINTMENTS_REFRESH_MS,
    )
    return () => clearInterval(timer)
  }, [range, load])

  /** Called by the calendar when its visible dates change. */
  const showRange = useCallback((next: DateRange) => {
    setRange((prev) => (prev && prev.from === next.from && prev.to === next.to ? prev : next))
  }, [])

  const reload = useCallback(() => {
    if (range) void load(range, { force: true })
  }, [range, load])

  const create = useCallback(
    async (input: CreateAppointmentInput, display: Required<AppointmentDisplay>) => {
      const id = `${TEMP_PREFIX}${++seq.current}`
      const slot = { date: input.date, startTime: input.startTime, endTime: input.endTime }
      const nowIso = new Date().toISOString()
      const temp: CalendarAppointment = {
        id,
        ...slot,
        patientId: input.patientId ?? display.patient.id,
        doctorId: input.doctorId,
        notes: input.notes ?? null,
        status:
          resolveStatus({
            slot,
            previous: null,
            requested: input.status,
            slotChanged: true,
            now: new Date(),
          }) ?? 'PENDING',
        patient: display.patient,
        doctor: display.doctor,
        createdAt: nowIso,
        updatedAt: nowIso,
        optimistic: true,
      }
      commit((list) => [...list, temp])
      clearAppointmentsCache()

      try {
        const saved = await createAppointment(input)
        confirmed.current.set(saved.id, saved)
        replaceItem(id, saved)
      } catch (error) {
        commit((list) => list.filter((a) => a.id !== id))
        toastError(error, 'appointments.toast.createFailed')
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs + stable commit
    [commit, toastError],
  )

  const update = useCallback(
    async (id: string, patch: UpdateAppointmentInput, display: AppointmentDisplay = {}) => {
      const prev = itemsRef.current.find((a) => a.id === id)
      if (!prev || isTempId(id)) return

      const { slot, slotChanged } = mergeSlot(prev, patch)
      const next: CalendarAppointment = {
        ...prev,
        ...slot,
        patientId: patch.patientId ?? prev.patientId,
        doctorId: patch.doctorId ?? prev.doctorId,
        notes: patch.notes === undefined ? prev.notes : patch.notes,
        patient: display.patient ?? prev.patient,
        doctor: display.doctor ?? prev.doctor,
        status:
          resolveStatus({
            slot,
            previous: prev.status,
            requested: patch.status,
            slotChanged,
            now: new Date(),
          }) ?? prev.status,
        optimistic: true,
      }
      replaceItem(id, next)
      clearAppointmentsCache()

      const op = begin(id)
      try {
        const saved = await updateAppointment(id, patch)
        confirmed.current.set(id, saved)
        if (isLatest(id, op)) replaceItem(id, saved)
      } catch (error) {
        if (isLatest(id, op)) {
          const back = confirmed.current.get(id) ?? { ...prev, optimistic: false }
          replaceItem(id, back)
        }
        toastError(error, 'appointments.toast.saveFailed')
      } finally {
        end(id)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs + stable commit
    [commit, toastError],
  )

  const remove = useCallback(
    async (id: string) => {
      const prev = itemsRef.current.find((a) => a.id === id)
      if (!prev || isTempId(id)) return

      commit((list) => list.filter((a) => a.id !== id))
      clearAppointmentsCache()
      deleting.current.add(id)
      const op = begin(id)
      try {
        await deleteAppointment(id)
        confirmed.current.delete(id)
      } catch (error) {
        // Already gone on the server: the delete is what we wanted.
        if (error instanceof ApiError && error.status === 404) {
          confirmed.current.delete(id)
        } else {
          if (isLatest(id, op)) {
            const back = confirmed.current.get(id) ?? { ...prev, optimistic: false }
            commit((list) => [...list.filter((a) => a.id !== id), back])
          }
          toastError(error, 'appointments.toast.deleteFailed')
        }
      } finally {
        deleting.current.delete(id)
        end(id)
      }
    },

    [commit, toastError],
  )

  return { items, status, range, showRange, reload, create, update, remove }
}
