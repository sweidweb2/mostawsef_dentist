import { useState } from 'react'

import { Form } from '@/components/forms'
import { useI18n } from '@/i18n'
import type { Appointment } from '@/services/appointments'
import type { AppointmentWork } from '@/services/visits'
import { updateWork, type Work } from '@/services/works'

import { FormActions } from '../components/FormDialogFooter'
import {
  SidePanelBody,
  SidePanelFooter,
  SidePanelHeader,
  SidePanelStep,
} from '../components/SidePanel'
import { useUnsavedChanges } from '../components/useUnsavedChanges'
import { TeethPanelStep, type TeethRequest } from '../teeth/TeethDialog'
import { useWorkCache } from '../works/useWorkCache'
import { useWorkForm } from '../works/useWorkForm'
import { AppointmentPaymentStep } from './AppointmentPayments'
import { AppointmentWorkPanel } from './AppointmentWorkPanel'
import type { AppointmentStep } from './useAppointmentWorks'

type AppointmentWorkStepsProps = {
  step: AppointmentStep
  appointment: Appointment
  works: AppointmentWork[]
  ownWork: AppointmentWork | null
  /** The open appointment's works list: patched from each answer, left out of the reload. */
  listKey: readonly unknown[]
  upsert: (work: Work, createdHere?: boolean) => void
  remove: (workId: string) => void
  onBack: () => void
  onClose: () => void
}

/**
 * The steps the appointment panel opens over its form: add a work, edit one (also "add items to
 * this visit's work"), or record a payment. Each save writes the server's answer into the open
 * works list; Back returns to the form.
 */
export function AppointmentWorkSteps({
  step,
  appointment,
  works,
  ownWork,
  listKey,
  upsert,
  remove,
  onBack,
  onClose,
}: AppointmentWorkStepsProps) {
  if (step.kind === 'form') return null

  if (step.kind === 'add') {
    return (
      <SidePanelStep>
        <AppointmentWorkPanel
          appointment={appointment}
          linkedIds={works.map((w) => w.id)}
          hasOwnWork={ownWork !== null}
          listKey={listKey}
          onAdded={upsert}
          onBack={onBack}
          onClose={onClose}
        />
      </SidePanelStep>
    )
  }

  // The latest copy of the work (a payment or an edit may have changed it meanwhile).
  const work = works.find((w) => w.id === step.workId)
  if (!work) return null

  if (step.kind === 'pay') {
    return (
      <SidePanelStep>
        <AppointmentPaymentStep
          work={work}
          listKey={listKey}
          onPaid={upsert}
          onBack={onBack}
          onClose={onClose}
        />
      </SidePanelStep>
    )
  }

  return (
    <AppointmentWorkEditStep
      key={work.id}
      appointment={appointment}
      work={work}
      listKey={listKey}
      onSaved={(saved) => upsert(saved)}
      onDeleted={() => remove(work.id)}
      onBack={onBack}
      onClose={onClose}
    />
  )
}

type AppointmentWorkEditStepProps = {
  appointment: Appointment
  work: AppointmentWork
  listKey: readonly unknown[]
  onSaved: (work: Work) => void
  onDeleted: () => void
  onBack: () => void
  onClose: () => void
}

/**
 * Edit a work of the appointment in the panel: its items and teeth (new ones are done today), or
 * delete it with its payments and links. Its patient and doctor are the appointment's, fixed.
 */
function AppointmentWorkEditStep({
  appointment,
  work,
  listKey,
  onSaved,
  onDeleted,
  onBack,
  onClose,
}: AppointmentWorkEditStepProps) {
  const { t } = useI18n()
  const syncCache = useWorkCache()
  const [teethRequest, setTeethRequest] = useState<TeethRequest | null>(null)
  const form = useWorkForm({
    target: { kind: 'edit', work },
    fixed: { patient: { ...appointment.patient, phone: null }, doctor: appointment.doctor },
    save: (input) => updateWork(work.id, { items: input.items }),
    onSaved: (saved) => {
      onSaved(saved)
      syncCache(saved, undefined, listKey)
      onBack()
    },
    onDeleted: () => {
      onDeleted()
      onBack()
    },
    idPrefix: 'edit-work',
    onPickTeeth: setTeethRequest,
    resetKey: work.id,
  })
  const unsaved = useUnsavedChanges(form.isDirty && !form.isBusy)
  const back = () => (form.isDirty && unsaved ? unsaved.confirmDiscard(onBack) : onBack())

  return (
    <>
      <SidePanelStep active={teethRequest === null}>
        <section aria-label={t('works.editWork')} className="flex min-h-0 flex-1 flex-col">
          <Form
            onSubmit={form.submit}
            noValidate
            className="min-h-0 flex-1 gap-0"
            aria-label={t('works.editWork')}
          >
            <SidePanelHeader
              title={t('works.editWork')}
              description={t('works.editDescription')}
              onBack={back}
              onClose={onClose}
            />
            <SidePanelBody>{form.fields}</SidePanelBody>
            <SidePanelFooter>
              <FormActions
                isEdit
                onDelete={form.requestDelete}
                confirmsDelete
                onCancel={back}
                isBusy={form.isBusy}
              />
            </SidePanelFooter>
          </Form>
        </section>
      </SidePanelStep>
      {teethRequest ? (
        <SidePanelStep>
          <TeethPanelStep
            request={teethRequest}
            onBack={() => setTeethRequest(null)}
            onClose={onClose}
          />
        </SidePanelStep>
      ) : null}
      {form.confirmations}
    </>
  )
}
