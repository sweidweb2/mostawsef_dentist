import { type FormEvent, useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cn } from 'cn'
import { CircleAlert, CircleCheck, FolderOpen, Save, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'

import { AsyncState } from '@/components/feedback'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { type DesktopPreferences, getDesktop } from '@/lib/desktop'
import { queryKeys } from '@/lib/query'
import {
  BACKUP_FORMATS,
  BACKUP_STALE_AFTER_MS,
  type BackupFormat,
  type BackupSettings,
  type BackupSettingsInput,
  type FolderState,
  getBackupSettings,
  KEEP_AUTOMATIC_MAX,
  KEEP_AUTOMATIC_MIN,
  saveBackupSettings,
} from '@/services/backups'

import { SettingsSection } from './SettingsSection'

type Form = {
  folder: string
  fallbackFolder: string
  autoEnabled: boolean
  keep: string
  autoFormat: BackupFormat
}

const toForm = (s: BackupSettings): Form => ({
  folder: s.folder ?? '',
  fallbackFolder: s.fallbackFolder ?? '',
  autoEnabled: s.autoEnabled,
  keep: String(s.keepAutomatic),
  autoFormat: s.autoFormat,
})

/** Clinic Settings · Backups: the backup folder, its fallback, and the automatic rules. */
export function BackupSection() {
  const { t } = useI18n()
  const settings = useQuery({
    queryKey: queryKeys.backups.settings(),
    queryFn: ({ signal }) => getBackupSettings(signal),
  })

  return (
    <SettingsSection
      id="backups"
      title={t('settings.backup.title')}
      description={t('settings.backup.description')}
    >
      <CardContent className="flex flex-col gap-6">
        <AsyncState error={settings.error ?? undefined} onRetry={() => void settings.refetch()}>
          {settings.data ? <BackupSettingsForm settings={settings.data} /> : null}
        </AsyncState>
        <BackgroundPreferences />
      </CardContent>
    </SettingsSection>
  )
}

function FolderStateNote({ state }: { state: FolderState }) {
  const { t } = useI18n()
  if (state === 'NOT_SET') return null
  const ok = state === 'OK'
  const Icon = ok ? CircleCheck : CircleAlert
  return (
    <p
      className={cn(
        'flex items-center gap-1.5 text-sm',
        ok ? 'text-action-success' : 'text-action-warning',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {t(`settings.backup.state.${state}`)}
    </p>
  )
}

function FolderField({
  label,
  hint,
  value,
  state,
  disabled,
  onChange,
}: {
  label: string
  hint: string
  value: string
  state: FolderState
  disabled: boolean
  onChange: (value: string) => void
}) {
  const { t } = useI18n()
  const id = useId()
  const desktop = getDesktop()

  async function browse() {
    const picked = await desktop?.pickFolder?.(value || null)
    if (picked) onChange(picked)
  }

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={id}
          dir="ltr"
          className="font-mono rtl:text-right"
          value={value}
          placeholder={t('settings.backup.folderPlaceholder')}
          disabled={disabled}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />
        <div className="flex gap-2">
          {desktop?.pickFolder ? (
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => void browse()}
            >
              <FolderOpen aria-hidden />
              {t('settings.backup.browse')}
            </Button>
          ) : null}
          {value ? (
            <Button
              type="button"
              variant="ghost"
              disabled={disabled}
              onClick={() => onChange('')}
              aria-label={`${t('settings.backup.clear')} · ${label}`}
            >
              <X aria-hidden />
              {t('settings.backup.clear')}
            </Button>
          ) : null}
        </div>
      </div>
      <FieldDescription>{hint}</FieldDescription>
      <FolderStateNote state={state} />
    </Field>
  )
}

/** The last backup, and a warning when it is a week old (or there is none) — not only in the portal. */
function LastBackupStatus({ settings }: { settings: BackupSettings }) {
  const { t, formatDate } = useI18n()
  // Measured when the settings were loaded (render stays pure).
  const [loadedAt] = useState(() => Date.now())
  const last = settings.lastSuccessAt ? new Date(settings.lastSuccessAt) : null
  const when = last ? formatDate(last, { dateStyle: 'medium', timeStyle: 'short' }) : null

  if (last && loadedAt - last.getTime() <= BACKUP_STALE_AFTER_MS) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('settings.backup.lastBackup', { date: when ?? '' })}
      </p>
    )
  }
  return (
    <Alert role="alert">
      <TriangleAlert aria-hidden />
      <AlertTitle>
        {t(last ? 'settings.backup.staleTitle' : 'settings.backup.neverTitle')}
      </AlertTitle>
      <AlertDescription>
        {when ? `${t('settings.backup.lastBackup', { date: when })}. ` : ''}
        {t('settings.backup.staleHint')}
      </AlertDescription>
    </Alert>
  )
}

function BackupSettingsForm({ settings }: { settings: BackupSettings }) {
  const { t, toastError } = useI18n()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<Form>(() => toForm(settings))
  const [keepError, setKeepError] = useState<string | null>(null)
  const [folderError, setFolderError] = useState<string | null>(null)
  const ids = { auto: useId(), keep: useId(), format: useId() }

  useEffect(() => setForm(toForm(settings)), [settings])

  const save = useMutation({
    mutationFn: saveBackupSettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.backups.settings(), saved)
      const unreachable =
        (saved.folder && saved.folderState !== 'OK') ||
        (saved.fallbackFolder && saved.fallbackFolderState !== 'OK')
      if (unreachable) toast.warning(t('settings.backup.savedUnreachable'))
      else toast.success(t('settings.backup.saved'))
    },
    onError: (error) => toastError(error, 'settings.backup.toast.saveFailed'),
  })

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((current) => ({ ...current, [key]: value }))

  function submit(event: FormEvent) {
    event.preventDefault()
    const keep = Number(form.keep)
    const keepOk =
      Number.isInteger(keep) && keep >= KEEP_AUTOMATIC_MIN && keep <= KEEP_AUTOMATIC_MAX
    const folderOk = Boolean(form.folder.trim()) || !form.fallbackFolder.trim()
    setKeepError(
      keepOk
        ? null
        : t('settings.backup.errors.keepRange', {
            min: KEEP_AUTOMATIC_MIN,
            max: KEEP_AUTOMATIC_MAX,
          }),
    )
    setFolderError(folderOk ? null : t('settings.backup.errors.folderRequired'))
    if (!keepOk || !folderOk) return
    const input: BackupSettingsInput = {
      folder: form.folder.trim() || null,
      fallbackFolder: form.fallbackFolder.trim() || null,
      autoEnabled: form.autoEnabled,
      keepAutomatic: keep,
      autoFormat: form.autoFormat,
    }
    save.mutate(input)
  }

  const disabled = !settings.canEdit || save.isPending
  const formatItems = Object.fromEntries(
    BACKUP_FORMATS.map((f) => [f, t(`settings.backup.formats.${f}`)]),
  )

  return (
    <form onSubmit={submit} noValidate aria-label={t('settings.backup.title')}>
      <FieldGroup>
        <LastBackupStatus settings={settings} />
        {!settings.canEdit ? (
          <p className="text-sm text-muted-foreground">{t('settings.backup.readOnly')}</p>
        ) : null}

        <FolderField
          label={t('settings.backup.folder')}
          hint={t('settings.backup.folderHint')}
          value={form.folder}
          state={form.folder === (settings.folder ?? '') ? settings.folderState : 'NOT_SET'}
          disabled={disabled}
          onChange={(value) => set('folder', value)}
        />
        <div className="flex flex-col gap-2">
          <FolderField
            label={t('settings.backup.fallbackFolder')}
            hint={t('settings.backup.fallbackHint')}
            value={form.fallbackFolder}
            state={
              form.fallbackFolder === (settings.fallbackFolder ?? '')
                ? settings.fallbackFolderState
                : 'NOT_SET'
            }
            disabled={disabled}
            onChange={(value) => set('fallbackFolder', value)}
          />
          {folderError ? <FieldError>{folderError}</FieldError> : null}
        </div>
        {settings.defaultFolder ? (
          <p className="text-sm text-muted-foreground">
            {t('settings.backup.defaultFolder', { path: '' })}
            <bdi dir="ltr" className="font-mono break-all">
              {settings.defaultFolder}
            </bdi>
          </p>
        ) : null}

        <Separator />

        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor={ids.auto}>{t('settings.backup.automatic')}</FieldLabel>
            <FieldDescription>{t('settings.backup.automaticHint')}</FieldDescription>
          </FieldContent>
          <Switch
            id={ids.auto}
            checked={form.autoEnabled}
            disabled={disabled}
            onCheckedChange={(checked) => set('autoEnabled', checked)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={Boolean(keepError) || undefined}>
            <FieldLabel htmlFor={ids.keep}>{t('settings.backup.keep')}</FieldLabel>
            <Input
              id={ids.keep}
              type="number"
              inputMode="numeric"
              min={KEEP_AUTOMATIC_MIN}
              max={KEEP_AUTOMATIC_MAX}
              className="w-32"
              value={form.keep}
              disabled={disabled || !form.autoEnabled}
              aria-invalid={Boolean(keepError) || undefined}
              onChange={(e) => set('keep', e.target.value)}
            />
            <FieldDescription>{t('settings.backup.keepHint')}</FieldDescription>
            <FieldError>{keepError}</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.format}>{t('settings.backup.format')}</FieldLabel>
            <Select
              items={formatItems}
              value={form.autoFormat}
              disabled={disabled || !form.autoEnabled}
              onValueChange={(v) => v && set('autoFormat', v as BackupFormat)}
            >
              <SelectTrigger id={ids.format} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BACKUP_FORMATS.map((f) => (
                  <SelectItem key={f} value={f}>
                    {formatItems[f]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {settings.canEdit ? (
          <div>
            <Button type="submit" disabled={disabled}>
              <Save aria-hidden />
              {t('settings.backup.save')}
            </Button>
          </div>
        ) : null}
      </FieldGroup>
    </form>
  )
}

/** Desktop only: tray + start with Windows. Applied at once (they live in the desktop shell). */
function BackgroundPreferences() {
  const { t, toastError } = useI18n()
  const bridge = getDesktop()?.preferences
  const [prefs, setPrefs] = useState<DesktopPreferences | null>(null)
  const ids = { background: useId(), login: useId() }

  useEffect(() => {
    if (!bridge) return
    let active = true
    bridge
      .get()
      .then((value) => active && setPrefs(value))
      .catch((error: unknown) => toastError(error, 'settings.backup.toast.preferenceFailed'))
    return () => {
      active = false
    }
  }, [bridge, toastError])

  if (!bridge || !prefs) return null

  async function change(patch: Partial<DesktopPreferences>) {
    try {
      const next = await bridge?.set(patch)
      if (next) setPrefs(next)
    } catch (error) {
      toastError(error, 'settings.backup.toast.preferenceFailed')
    }
  }

  return (
    <section aria-label={t('settings.backup.background.title')} className="flex flex-col gap-4">
      <Separator />
      <h3 className="text-sm font-medium">{t('settings.backup.background.title')}</h3>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={ids.background}>
            {t('settings.backup.background.runInBackground')}
          </FieldLabel>
          <FieldDescription>{t('settings.backup.background.runInBackgroundHint')}</FieldDescription>
        </FieldContent>
        <Switch
          id={ids.background}
          checked={prefs.runInBackground}
          onCheckedChange={(checked) => void change({ runInBackground: checked })}
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={ids.login}>
            {t('settings.backup.background.startWithWindows')}
          </FieldLabel>
          <FieldDescription>
            {t('settings.backup.background.startWithWindowsHint')}
          </FieldDescription>
        </FieldContent>
        <Switch
          id={ids.login}
          checked={prefs.startWithWindows}
          onCheckedChange={(checked) => void change({ startWithWindows: checked })}
        />
      </Field>
    </section>
  )
}
