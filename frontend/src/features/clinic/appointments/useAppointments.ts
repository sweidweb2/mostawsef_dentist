import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'

import { useI18n } from '@/i18n'
import { ApiError } from '@/services/api'
import {
  type Appointment,
  createAppointment,
  type CreateAppointmentInput,
  deleteAppointment,
  updateAppointment,
  type UpdateAppointmentInput,
} from '@/services/appointments'

import {
  clearAppointmentsCache,
  type DateRange,
  rangeQuery,
  removeFromRange,
  upsertInRange,
} from './rangeCache'
import { mergeSlot, resolveStatus } from './status'

export { clearAppointmentsCache, type DateRange, RANGE_FRESH_MS } from './rangeCache'

/** An appointment on screen; `optimistic` while the server hasn't confirmed the latest change. */
export type CalendarAppointment = Appointment & { optimistic?: boolean }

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

/** Changes not confirmed yet, by id, drawn over the cached range: a copy, or null = deleted. */
type Pending = ReadonlyMap<string, CalendarAppointment | null>

const NO_RANGE: DateRange = { from: '', to: '' }

/**
 * One doctor's appointments in the visible range (the query cache, `rangeCache`) + optimistic
 * create / update / delete.
 *
 * Every change shows at once (status included, via the same rule as the server) as a pending copy
 * over the cached range, then calls the API: success writes the server's copy into the cache and
 * drops the pending one; failure only drops it, so the appointment is back to its last confirmed
 * version, with a toast. Per-appointment op numbers make sure a slow, older answer never
 * overwrites a newer change; a range reload never hides changes still in flight.
 */
export function useAppointments(doctorId: string) {
  const { toastError } = useI18n()
  const queryClient = useQueryClient()
  const [range, setRange] = useState<DateRange | null>(null)
  const [pending, setPending] = useState<Pending>(() => new Map())
  // Synchronous mirror of `pending`, so back-to-back changes see each other.
  const pendingRef = useRef<Pending>(pending)
  const changePending = (change: (next: Map<string, CalendarAppointment | null>) => void) => {
    const next = new Map(pendingRef.current)
    change(next)
    pendingRef.current = next
    setPending(next)
  }
  const query = useQuery({
    ...rangeQuery(range ?? NO_RANGE, doctorId),
    enabled: range !== null,
    // The last week stays on screen while the next one loads.
    placeholderData: keepPreviousData,
  })
  const key = rangeQuery(range ?? NO_RANGE, doctorId).queryKey

  const items = useMemo(() => {
    const base = query.data ?? []
    const shown: CalendarAppointment[] = base
      .filter((a) => pending.get(a.id) !== null)
      .map((a) => pending.get(a.id) ?? a)
    const inRange = new Set(base.map((a) => a.id))
    for (const [id, a] of pending) if (a && !inRange.has(id)) shown.push(a)
    return shown
  }, [query.data, pending])
  // A failed load is told once — except the 30-minute refresh, which just keeps the data.
  const quietRefresh = useRef(false)
  const { error, errorUpdatedAt, refetch } = query
  useEffect(() => {
    if (!error) return
    if (quietRefresh.current) quietRefresh.current = false
    else toastError(error, 'appointments.toast.loadFailed')
  }, [error, errorUpdatedAt, toastError])

  const isOpen = range !== null
  useEffect(() => {
    if (!isOpen) return
    const timer = setInterval(() => {
      quietRefresh.current = true
      void refetch().then((r) => {
        if (!r.isError) quietRefresh.current = false
      })
    }, APPOINTMENTS_REFRESH_MS)
    return () => clearInterval(timer)
  }, [isOpen, refetch])

  /** Called by the calendar when its visible dates change. */
  const showRange = useCallback((next: DateRange) => {
    setRange((prev) => (prev && prev.from === next.from && prev.to === next.to ? prev : next))
  }, [])

  const seq = useRef(0)
  /** Latest op number per id: only it may drop the pending copy. */
  const latestOp = useRef(new Map<string, number>())
  /** Op number of the newest server copy written per id: an older answer is never written. */
  const confirmedOp = useRef(new Map<string, number>())

  const begin = (id: string, copy: CalendarAppointment | null) => {
    const op = ++seq.current
    latestOp.current.set(id, op)
    changePending((next) => next.set(id, copy))
    // Other cached weeks may hold this appointment: they reload when shown again.
    clearAppointmentsCache({ reloadShown: false })
    return op
  }
  const settle = (id: string, op: number) => {
    if (latestOp.current.get(id) !== op) return
    latestOp.current.delete(id)
    changePending((next) => next.delete(id))
  }
  /** The appointment as shown now: its pending copy, else the cached one (none if deleted). */
  const shown = (id: string): CalendarAppointment | undefined =>
    pendingRef.current.has(id)
      ? (pendingRef.current.get(id) ?? undefined)
      : queryClient.getQueryData<Appointment[]>(key)?.find((a) => a.id === id)
  const confirm = (op: number, saved: Appointment) => {
    if (op < (confirmedOp.current.get(saved.id) ?? 0)) return
    confirmedOp.current.set(saved.id, op)
    upsertInRange(key, saved)
    clearAppointmentsCache({ reloadShown: false })
  }

  async function create(input: CreateAppointmentInput, display: Required<AppointmentDisplay>) {
    const id = `${TEMP_PREFIX}${++seq.current}`
    const slot = { date: input.date, startTime: input.startTime, endTime: input.endTime }
    const nowIso = new Date().toISOString()
    const op = begin(id, {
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
    })
    try {
      confirm(op, await createAppointment(input))
    } catch (error) {
      toastError(error, 'appointments.toast.createFailed')
    } finally {
      settle(id, op)
    }
  }

  async function update(
    id: string,
    patch: UpdateAppointmentInput,
    display: AppointmentDisplay = {},
  ) {
    const prev = shown(id)
    if (!prev || isTempId(id)) return

    const { slot, slotChanged } = mergeSlot(prev, patch)
    const op = begin(id, {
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
    })
    try {
      confirm(op, await updateAppointment(id, patch))
    } catch (error) {
      toastError(error, 'appointments.toast.saveFailed')
    } finally {
      settle(id, op)
    }
  }

  async function remove(id: string) {
    const prev = shown(id)
    if (!prev || isTempId(id)) return

    const op = begin(id, null)
    try {
      await deleteAppointment(id)
      removeFromRange(key, id)
    } catch (error) {
      // Already gone on the server: the delete is what we wanted.
      if (error instanceof ApiError && error.status === 404) removeFromRange(key, id)
      else toastError(error, 'appointments.toast.deleteFailed')
    } finally {
      settle(id, op)
    }
  }

  const status: 'idle' | 'loading' | 'ready' | 'error' = !isOpen
    ? 'idle'
    : query.data !== undefined && !query.isPlaceholderData
      ? 'ready'
      : query.isFetching
        ? 'loading'
        : query.isError
          ? 'error'
          : 'ready'

  return { items, status, range, showRange, create, update, remove }
}
