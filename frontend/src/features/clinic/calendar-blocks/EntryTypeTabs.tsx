import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useI18n } from '@/i18n'

export type EntryType = 'appointment' | 'block'

/** Top of the calendar's "new" dialog: add an appointment, or free / unavailable time. */
export function EntryTypeTabs({
  value,
  onChange,
}: {
  value: EntryType
  onChange: (type: EntryType) => void
}) {
  const { t } = useI18n()
  return (
    <Tabs value={value} onValueChange={(next) => next !== value && onChange(next as EntryType)}>
      <TabsList className="w-full" aria-label={t('calendarBlocks.entryType')}>
        <TabsTrigger value="appointment">{t('calendarBlocks.appointmentTab')}</TabsTrigger>
        <TabsTrigger value="block">{t('calendarBlocks.blockTab')}</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
