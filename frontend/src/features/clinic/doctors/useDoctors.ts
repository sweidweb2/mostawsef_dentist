import { useCallback, useEffect, useState } from 'react'

import {
  createDoctor,
  deleteDoctor,
  type Doctor,
  type DoctorInput,
  listDoctors,
  updateDoctor,
} from '@/services/doctors'

const byName = (a: Doctor, b: Doctor) => a.name.localeCompare(b.name)

type DoctorsState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'success'; doctors: Doctor[] }

/**
 * Doctors list + CRUD. Mutations wait for the server, then patch the local list from its
 * answer — no full reload, so the page never flashes back to a skeleton.
 */
export function useDoctors() {
  const [state, setState] = useState<DoctorsState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    listDoctors(undefined, undefined, controller.signal).then(
      (page) => setState({ status: 'success', doctors: page.data }),
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', error })
      },
    )
    return () => controller.abort()
  }, [attempt])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  const patch = (update: (doctors: Doctor[]) => Doctor[]) =>
    setState((prev) =>
      prev.status === 'success' ? { status: 'success', doctors: update(prev.doctors) } : prev,
    )

  const create = useCallback(async (input: DoctorInput) => {
    const doctor = await createDoctor(input)
    patch((list) => [...list, doctor].sort(byName))
    return doctor
  }, [])

  const update = useCallback(async (id: string, input: DoctorInput) => {
    const doctor = await updateDoctor(id, input)
    patch((list) => list.map((d) => (d.id === id ? doctor : d)).sort(byName))
    return doctor
  }, [])

  const remove = useCallback(async (id: string) => {
    await deleteDoctor(id)
    patch((list) => list.filter((d) => d.id !== id))
  }, [])

  return {
    doctors: state.status === 'success' ? state.doctors : [],
    isLoading: state.status === 'loading',
    error: state.status === 'error' ? state.error : undefined,
    reload,
    create,
    update,
    remove,
  }
}
