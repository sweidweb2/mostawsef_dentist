import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query'
import {
  type AppointmentWork,
  type AppointmentWorks,
  listAppointmentWorks,
} from '@/services/visits'
import type { Work } from '@/services/works'

/**
 * The works of a saved appointment (null = a new one: nothing to load), and how the panel writes
 * its own answers into that list: each save patches the list on screen instead of reloading it.
 */
export function useAppointmentWorks(appointmentId: string | null) {
  const queryClient = useQueryClient()
  const key = useMemo(() => queryKeys.visits.list(appointmentId ?? ''), [appointmentId])
  const visits = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listAppointmentWorks(appointmentId!, signal),
    enabled: appointmentId !== null,
  })
  const works = useMemo(() => visits.data?.works ?? [], [visits.data])

  const patch = useCallback(
    (update: (list: AppointmentWork[]) => AppointmentWork[]) =>
      queryClient.setQueryData<AppointmentWorks>(key, (old) =>
        old ? { ...old, works: update(old.works) } : old,
      ),
    [queryClient, key],
  )

  /** A work as the server answered it: replaced in place, or added (linked or created here). */
  const upsert = useCallback(
    (work: Work, createdHere = false) =>
      patch((list) =>
        list.some((w) => w.id === work.id)
          ? list.map((w) => (w.id === work.id ? { ...work, createdHere: w.createdHere } : w))
          : [...list, { ...work, createdHere }],
      ),
    [patch],
  )

  const remove = useCallback(
    (workId: string) => patch((list) => list.filter((w) => w.id !== workId)),
    [patch],
  )

  return {
    /** The list's query key (left out of `useWorkCache`'s reload: it is patched here). */
    key,
    works,
    isPending: appointmentId !== null && visits.isPending,
    /** The work created in this appointment ("this visit's work"), the first if several. */
    ownWork: works.find((w) => w.createdHere) ?? null,
    /** The appointment's works with money left to pay (the Payments section). */
    owing: works.filter((w) => w.remaining > 0),
    upsert,
    remove,
  }
}

/** What the panel shows over the appointment's form: one step at a time. */
export type AppointmentStep =
  | { kind: 'form' }
  /** Link an existing work, or create one (a separate one once the visit has its own). */
  | { kind: 'add' }
  | { kind: 'edit-work'; workId: string }
  | { kind: 'pay'; workId: string }

/** The panel's current step and how to move between them (Back always returns to the form). */
export function useAppointmentSteps() {
  const [step, setStep] = useState<AppointmentStep>({ kind: 'form' })
  return {
    step,
    back: useCallback(() => setStep({ kind: 'form' }), []),
    openAdd: useCallback(() => setStep({ kind: 'add' }), []),
    openEdit: useCallback((workId: string) => setStep({ kind: 'edit-work', workId }), []),
    openPay: useCallback((work: Work) => setStep({ kind: 'pay', workId: work.id }), []),
  }
}
