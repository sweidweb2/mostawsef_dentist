import { useCallback, useEffect, useState } from 'react'

import {
  createWorkCategory,
  deleteWorkCategory,
  listWorkCategories,
  updateWorkCategory,
  type WorkCategory,
  type WorkCategoryInput,
} from '@/services/workCategories'

const byName = (a: WorkCategory, b: WorkCategory) => a.name.localeCompare(b.name)

type State =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'success'; categories: WorkCategory[] }

/**
 * Price list + CRUD. Mutations wait for the server, then patch the local list from its answer —
 * no full reload, so the table never flashes back to a skeleton.
 */
export function useWorkCategories() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    listWorkCategories(undefined, undefined, controller.signal).then(
      (page) => setState({ status: 'success', categories: page.data }),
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

  const patch = (update: (list: WorkCategory[]) => WorkCategory[]) =>
    setState((prev) =>
      prev.status === 'success' ? { status: 'success', categories: update(prev.categories) } : prev,
    )

  const create = useCallback(async (input: WorkCategoryInput) => {
    const category = await createWorkCategory(input)
    patch((list) => [...list, category].sort(byName))
    return category
  }, [])

  const update = useCallback(async (id: string, input: WorkCategoryInput) => {
    const category = await updateWorkCategory(id, input)
    patch((list) => list.map((c) => (c.id === id ? category : c)).sort(byName))
    return category
  }, [])

  const remove = useCallback(async (id: string) => {
    await deleteWorkCategory(id)
    patch((list) => list.filter((c) => c.id !== id))
  }, [])

  return {
    categories: state.status === 'success' ? state.categories : [],
    isLoading: state.status === 'loading',
    error: state.status === 'error' ? state.error : undefined,
    reload,
    create,
    update,
    remove,
  }
}
