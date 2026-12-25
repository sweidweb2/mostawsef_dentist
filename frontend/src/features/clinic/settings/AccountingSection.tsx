import { type FormEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Save } from 'lucide-react'
import { toast } from 'sonner'

import { AsyncState } from '@/components/feedback'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { queryKeys } from '@/lib/query'
import {
  type AccountingSettings,
  centerPercentOf,
  getAccountingSettings,
  saveAccountingSettings,
} from '@/services/accounting'

import { parsePercent, percentText } from '../accounting/percent'
import { SettingsSection } from './SettingsSection'

/** The default doctor / center split of a settled day (each settlement keeps its own). */
export function AccountingSection() {
  const { t } = useI18n()
  const settings = useQuery({
    queryKey: queryKeys.accounting.settings(),
    queryFn: ({ signal }) => getAccountingSettings(signal),
  })
  return (
    <SettingsSection
      id="accounting"
      title={t('settings.accounting.title')}
      description={t('settings.accounting.description')}
    >
      <CardContent>
        <AsyncState
          isLoading={settings.isLoading}
          error={settings.error ?? undefined}
          onRetry={() => void settings.refetch()}
        >
          {settings.data ? (
            <SplitForm key={settings.data.doctorPercent} saved={settings.data} />
          ) : null}
        </AsyncState>
      </CardContent>
    </SettingsSection>
  )
}

function SplitForm({ saved }: { saved: AccountingSettings }) {
  const { t, toastError } = useI18n()
  const queryClient = useQueryClient()
  const [doctor, setDoctor] = useState(percentText(saved.doctorPercent))
  const [center, setCenter] = useState(percentText(centerPercentOf(saved.doctorPercent)))
  const doctorPercent = parsePercent(doctor)
  const centerPercent = parsePercent(center)
  const invalid = t('accounting.settlement.errors.percentInvalid')

  const save = useMutation({
    mutationFn: saveAccountingSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(queryKeys.accounting.settings(), next)
      toast.success(t('settings.accounting.saved'))
    },
    onError: (error) => toastError(error, 'settings.accounting.saveFailed'),
  })

  // Editing one share moves the other, so they always make 100.
  function edit(field: 'doctor' | 'center', text: string) {
    const percent = parsePercent(text)
    const other = percent === null ? null : percentText(centerPercentOf(percent))
    if (field === 'doctor') {
      setDoctor(text)
      if (other !== null) setCenter(other)
    } else {
      setCenter(text)
      if (other !== null) setDoctor(other)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (doctorPercent === null || centerPercent === null) return
    save.mutate({ doctorPercent })
  }

  const isDirty = doctorPercent !== saved.doctorPercent

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
      <Field className="w-40" data-invalid={doctorPercent === null || undefined}>
        <FieldLabel htmlFor="settings-doctor-percent">
          {t('settings.accounting.doctorPercent')}
        </FieldLabel>
        <Input
          id="settings-doctor-percent"
          inputMode="decimal"
          dir="ltr"
          className="tabular-nums rtl:text-right"
          value={doctor}
          onChange={(e) => edit('doctor', e.target.value)}
          aria-invalid={doctorPercent === null || undefined}
        />
        <FieldError>{doctorPercent === null ? invalid : undefined}</FieldError>
      </Field>
      <Field className="w-40" data-invalid={centerPercent === null || undefined}>
        <FieldLabel htmlFor="settings-center-percent">
          {t('settings.accounting.centerPercent')}
        </FieldLabel>
        <Input
          id="settings-center-percent"
          inputMode="decimal"
          dir="ltr"
          className="tabular-nums rtl:text-right"
          value={center}
          onChange={(e) => edit('center', e.target.value)}
          aria-invalid={centerPercent === null || undefined}
        />
        <FieldError>{centerPercent === null ? invalid : undefined}</FieldError>
      </Field>
      <Button
        type="submit"
        disabled={!isDirty || doctorPercent === null || centerPercent === null || save.isPending}
      >
        <Save aria-hidden />
        {t('common.save')}
      </Button>
    </form>
  )
}
