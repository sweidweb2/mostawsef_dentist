import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'

import { useI18n } from '@/i18n'

import { ConfirmDialog } from './ConfirmDialog'

/*
 * Unsaved edits in a side panel: each form reports whether it has any; the page asks "Discard
 * changes?" before showing something else or closing the panel.
 */

type UnsavedApi = {
  setDirty: (id: string, dirty: boolean) => void
  /** Asks "Discard changes?" and runs `action` on yes. */
  confirmDiscard: (action: () => void) => void
}

const UnsavedContext = createContext<UnsavedApi | null>(null)

/** Reports a form's unsaved edits to the panel, which asks before they are dropped. */
export function useUnsavedChanges(isDirty: boolean) {
  const api = useContext(UnsavedContext)
  const id = useId()
  useEffect(() => {
    api?.setDirty(id, isDirty)
    return () => api?.setDirty(id, false)
  }, [api, id, isDirty])
  return api
}

/**
 * Owned by the page that hosts the panel: `guard(action)` runs the action at once, or after the
 * user agrees to drop the unsaved edits of any form in the panel. Render `provider` around the
 * panel and `dialog` once.
 */
export function useUnsavedGuard() {
  const { t } = useI18n()
  const dirty = useRef(new Set<string>())
  const [pending, setPending] = useState<{ action: () => void } | null>(null)
  const api = useMemo<UnsavedApi>(
    () => ({
      setDirty: (id, isDirty) => {
        if (isDirty) dirty.current.add(id)
        else dirty.current.delete(id)
      },
      confirmDiscard: (action) => setPending({ action }),
    }),
    [],
  )
  const guard = useCallback((action: () => void) => {
    if (dirty.current.size === 0) action()
    else setPending({ action })
  }, [])

  const provider = useCallback(
    (children: ReactNode) => (
      <UnsavedContext.Provider value={api}>{children}</UnsavedContext.Provider>
    ),
    [api],
  )
  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title={t('common.discardTitle')}
      description={t('common.discardDescription')}
      confirmLabel={t('common.discard')}
      destructive
      onCancel={() => setPending(null)}
      onConfirm={() => {
        const action = pending?.action
        setPending(null)
        action?.()
      }}
    />
  )
  return { guard, provider, dialog }
}
