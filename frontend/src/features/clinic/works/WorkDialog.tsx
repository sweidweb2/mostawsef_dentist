import { Form } from '@/components/forms'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useI18n } from '@/i18n'
import type { PatientOption } from '@/services/appointments'
import { createWork, updateWork, type Work } from '@/services/works'

import { FormDialogFooter } from '../components/FormDialogFooter'
import { useWorkCache } from './useWorkCache'
import { useWorkForm } from './useWorkForm'

export type WorkDialogState =
  { mode: 'create'; patient?: PatientOption } | { mode: 'edit'; work: Work } | null

type WorkDialogProps = {
  state: WorkDialogState
  onClose: () => void
  /** After a create/update succeeded. */
  onSaved?: (work: Work) => void
  /** After a delete succeeded. */
  onDeleted?: (id: string) => void
}

/** Create / edit / delete a work in a dialog (the patient page). Stays open on a refusal. */
export function WorkDialog({ state, onClose, onSaved, onDeleted }: WorkDialogProps) {
  if (!state) return <Dialog open={false} />
  return <OpenWorkDialog state={state} onClose={onClose} onSaved={onSaved} onDeleted={onDeleted} />
}

function OpenWorkDialog({
  state,
  onClose,
  onSaved,
  onDeleted,
}: WorkDialogProps & { state: NonNullable<WorkDialogState> }) {
  const { t } = useI18n()
  const syncCache = useWorkCache()
  const editing = state.mode === 'edit' ? state.work : null
  const form = useWorkForm({
    target: editing
      ? { kind: 'edit', work: editing }
      : { kind: 'create', patient: state.mode === 'create' ? state.patient : null },
    save: (input) => (editing ? updateWork(editing.id, input) : createWork(input)),
    onSaved: (work) => {
      syncCache(work)
      onSaved?.(work)
      onClose()
    },
    onDeleted: (work) => {
      onDeleted?.(work.id)
      onClose()
    },
    idPrefix: 'work',
    resetKey: state,
  })

  return (
    <Dialog open onOpenChange={(open) => !open && !form.isBusy && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? t('works.editWork') : t('works.newWork')}</DialogTitle>
          <DialogDescription>
            {editing ? t('works.editDescription') : t('works.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <Form onSubmit={form.submit} noValidate className="gap-4">
          {form.fields}
          <FormDialogFooter
            isEdit={form.isEdit}
            onDelete={form.requestDelete}
            confirmsDelete
            onCancel={onClose}
            isBusy={form.isBusy}
          />
        </Form>
      </DialogContent>
      {form.confirmations}
    </Dialog>
  )
}
