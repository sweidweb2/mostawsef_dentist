import { useState } from 'react'
import { Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { useI18n } from '@/i18n'

type FormActionsProps = {
  /** Edit mode: "Save" instead of "Create". */
  isEdit: boolean
  /** Shows the two-step delete button (asks once, then deletes). */
  onDelete?: () => void
  onCancel: () => void
  /** Disables the buttons while a save or delete runs. */
  isBusy?: boolean
  /** Disables Cancel alone (e.g. nothing to undo yet). */
  cancelDisabled?: boolean
}

/**
 * The actions of a clinic create / edit form: delete on one side, cancel + submit on the other.
 * Used as is in a side panel's footer; dialogs use `FormDialogFooter`.
 */
export function FormActions({
  isEdit,
  onDelete,
  onCancel,
  isBusy,
  cancelDisabled,
}: FormActionsProps) {
  const { t } = useI18n()
  const [confirmDelete, setConfirmDelete] = useState(false)

  return (
    <>
      {onDelete ? (
        confirmDelete ? (
          <Button type="button" variant="destructive" disabled={isBusy} onClick={onDelete}>
            <Trash2 aria-hidden />
            {t('common.confirmDelete')}
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden />
            {t('common.delete')}
          </Button>
        )
      ) : (
        <span />
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isBusy || cancelDisabled}
          onClick={onCancel}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={isBusy}>
          {isEdit ? t('common.save') : t('common.create')}
        </Button>
      </div>
    </>
  )
}

/** Footer of the clinic's create / edit dialogs: delete on one side, cancel + submit on the other. */
export function FormDialogFooter(props: FormActionsProps) {
  return (
    <DialogFooter className="sm:justify-between">
      <FormActions {...props} />
    </DialogFooter>
  )
}
