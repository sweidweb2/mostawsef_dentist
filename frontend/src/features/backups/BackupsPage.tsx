import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CircleCheck,
  CircleX,
  DatabaseBackup,
  DatabaseZap,
  FilterX,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  DataTablePagination,
  FilterSelect,
  formatDateTime,
  StatCard,
} from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import { PageContainer, PageHeader } from '@/components/layout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useListSearchParams } from '@/hooks/useListSearchParams'
import { queryKeys } from '@/lib/query'
import {
  type Backup,
  BACKUP_STALE_AFTER_MS,
  type BackupFormat,
  type BackupStatus,
  type BackupTrigger,
  createBackup,
  deleteBackup,
  downloadBackup,
  getBackupSettings,
  getBackupStats,
  listBackups,
  rerunBackup,
  resetData,
  restoreBackup,
} from '@/services/backups'
import { toastApiError } from '@/services/toast'

import {
  FORMAT_INFO,
  FORMAT_OPTIONS,
  formatBytes,
  STATUS_OPTIONS,
  TRIGGER_OPTIONS,
} from './backupLabels'
import { BackupsTable } from './components/BackupsTable'
import { DeleteBackupDialog } from './components/DeleteBackupDialog'
import { NewBackupDialog } from './components/NewBackupDialog'
import { ResetDataDialog } from './components/ResetDataDialog'
import { RestoreBackupDialog } from './components/RestoreBackupDialog'

/** SUPER portal · Backups — full copies of the database, with their history. */
export function BackupsPage() {
  useDocumentTitle('Backups')
  const queryClient = useQueryClient()

  const { page, limit, get, update, reset, hasFilters } = useListSearchParams()
  const status = get('status') as BackupStatus | undefined
  const format = get('format') as BackupFormat | undefined
  const trigger = get('trigger') as BackupTrigger | undefined
  const query = { page, limit, status, format, trigger }

  const backups = useQuery({
    queryKey: queryKeys.backups.list(query),
    queryFn: ({ signal }) => listBackups(query, signal),
    placeholderData: keepPreviousData,
  })
  // The clinic can change these from its Settings (no sign-in): surface what matters here.
  const settings = useQuery({
    queryKey: queryKeys.backups.settings(),
    queryFn: ({ signal }) => getBackupSettings(signal),
  })
  const stats = useQuery({
    queryKey: queryKeys.backups.stats(),
    queryFn: ({ signal }) => getBackupStats(signal),
  })

  const [isCreateOpen, setCreateOpen] = useState(false)
  const [toDelete, setToDelete] = useState<Backup | null>(null)
  const [toRestore, setToRestore] = useState<Backup | null>(null)
  const [isResetOpen, setResetOpen] = useState(false)

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.backups.all })

  // A failed run is recorded too, so the list is refreshed either way.
  const run = useMutation({
    mutationFn: (input: { format: BackupFormat } | { rerunOf: Backup }) =>
      'rerunOf' in input ? rerunBackup(input.rerunOf.id) : createBackup(input.format),
    onSuccess: (backup) => {
      setCreateOpen(false)
      toast.success('Backup created', {
        description: `${FORMAT_INFO[backup.format].label} · ${formatBytes(backup.sizeBytes ?? 0)} — choose where to save it`,
      })
      // Save it right away: the desktop app opens the "Save As" window to pick the folder.
      void download(backup)
    },
    onError: (error) => toastApiError(error, 'The backup failed'),
    onSettled: () => void invalidate(),
  })

  const remove = useMutation({
    mutationFn: (backup: Backup) => deleteBackup(backup.id),
    onSuccess: ({ fileLeftIn }) => {
      setToDelete(null)
      if (fileLeftIn) {
        toast.warning('Backup record deleted, but not its file', {
          description: `The file is still in ${fileLeftIn} (that drive isn't connected). Delete it there when it is.`,
        })
      } else {
        toast.success('Backup deleted')
      }
    },
    onError: (error) => toastApiError(error, 'Could not delete the backup'),
    onSettled: () => void invalidate(),
  })

  const restore = useMutation({
    mutationFn: (backup: Backup) => restoreBackup(backup.id),
    onSuccess: (result) => {
      setToRestore(null)
      toast.success('Backup restored', {
        description: `Tables: ${result.tableCount} · Rows: ${result.rowCount}. The data from just before is saved as ${result.safetyBackup.fileName}.`,
      })
      // Every screen's data changed: refetch everything.
      void queryClient.invalidateQueries()
    },
    onError: (error) => toastApiError(error, 'The restore failed'),
    onSettled: () => void invalidate(),
  })

  const resetAll = useMutation({
    mutationFn: resetData,
    onSuccess: (result) => {
      setResetOpen(false)
      toast.success('All data was reset', {
        description: `Rows deleted: ${result.rowCount} · Accounts removed: ${result.usersRemoved}. The data from just before is saved as ${result.safetyBackup.fileName}.`,
      })
      // Every screen's data changed: refetch everything.
      void queryClient.invalidateQueries()
    },
    onError: (error) => toastApiError(error, 'The reset failed'),
    onSettled: () => void invalidate(),
  })
  const isBusy = run.isPending || restore.isPending || resetAll.isPending

  async function download(backup: Backup) {
    try {
      await downloadBackup(backup)
    } catch (error) {
      toastApiError(error, 'Could not download the backup')
      void invalidate()
    }
  }

  const refresh = () => {
    void backups.refetch()
    void stats.refetch()
  }

  const statsData = stats.data
  const lastSuccessAt = statsData?.lastSuccessAt ?? null
  const isStale =
    statsData !== undefined &&
    (lastSuccessAt === null ||
      // Measured from when the stats were loaded (render stays pure).
      stats.dataUpdatedAt - new Date(lastSuccessAt).getTime() > BACKUP_STALE_AFTER_MS)
  const result = backups.data

  return (
    <PageContainer>
      <PageHeader
        title="Backups"
        description="Full copies of the clinic database: every table, in the format you choose."
        actions={
          <>
            <Button variant="outline" onClick={refresh} disabled={backups.isFetching}>
              <RefreshCw aria-hidden className={backups.isFetching ? 'animate-spin' : undefined} />
              Refresh
            </Button>
            <Button onClick={() => setCreateOpen(true)} disabled={run.isPending}>
              <DatabaseBackup aria-hidden />
              New backup
            </Button>
          </>
        }
      />

      {isStale ? (
        <Alert className="mb-6">
          <TriangleAlert aria-hidden />
          <AlertTitle>
            {lastSuccessAt ? 'No backup in the last 7 days' : 'No backup has been taken yet'}
          </AlertTitle>
          <AlertDescription>
            Take a backup and keep a downloaded copy outside this computer (a USB drive or cloud
            folder), so the clinic data survives a disk failure.
          </AlertDescription>
        </Alert>
      ) : null}

      {settings.data && !settings.data.autoEnabled ? (
        <Alert className="mb-6" role="alert">
          <TriangleAlert aria-hidden />
          <AlertTitle>Automatic backups are turned off</AlertTitle>
          <AlertDescription>
            Turned off in the clinic Settings
            {settings.data.updatedAt ? ` (${formatDateTime(settings.data.updatedAt)})` : ''}. Only
            backups made by hand are taken. Turn them back on in clinic Settings → Backups.
          </AlertDescription>
        </Alert>
      ) : null}
      {settings.data?.folder && settings.data.folderState !== 'OK' ? (
        <Alert className="mb-6" role="alert">
          <TriangleAlert aria-hidden />
          <AlertTitle>The backup folder can't be reached</AlertTitle>
          <AlertDescription>
            {settings.data.folder} is{' '}
            {settings.data.folderState === 'NOT_WRITABLE'
              ? 'not writable'
              : 'not connected or missing'}
            . New backups go to{' '}
            {settings.data.fallbackFolder && settings.data.fallbackFolderState === 'OK'
              ? `the fallback folder (${settings.data.fallbackFolder})`
              : "the app's own folder on this computer"}{' '}
            until it is back.
          </AlertDescription>
        </Alert>
      ) : null}

      <section aria-label="Backup summary" className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Successful"
          value={statsData?.succeeded}
          icon={CircleCheck}
          tone="success"
          hint={lastSuccessAt ? `Last: ${formatDateTime(lastSuccessAt)}` : 'None yet'}
        />
        <StatCard
          label="Failed"
          value={statsData?.failed}
          icon={CircleX}
          tone={statsData?.failed ? 'danger' : 'default'}
        />
        <StatCard
          label="Total backups"
          value={statsData?.total}
          icon={Archive}
          hint={statsData ? `${formatBytes(statsData.totalSizeBytes)} on disk` : undefined}
        />
      </section>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div
            role="search"
            aria-label="Filter backups"
            className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center"
          >
            <FilterSelect
              label="Status"
              value={status}
              options={STATUS_OPTIONS}
              onChange={(value) => update({ status: value })}
            />
            <FilterSelect
              label="Format"
              value={format}
              options={FORMAT_OPTIONS}
              onChange={(value) => update({ format: value })}
            />
            <FilterSelect
              label="Why"
              value={trigger}
              options={TRIGGER_OPTIONS}
              onChange={(value) => update({ trigger: value })}
            />
            {hasFilters ? (
              <Button variant="ghost" onClick={reset}>
                <FilterX aria-hidden />
                Reset
              </Button>
            ) : null}
          </div>

          <AsyncState error={!result ? (backups.error ?? undefined) : undefined} onRetry={refresh}>
            <BackupsTable
              rows={result?.data}
              isLoading={backups.isFetching}
              isBusy={isBusy}
              onDownload={(backup) => void download(backup)}
              onRerun={(backup) => run.mutate({ rerunOf: backup })}
              onRestore={setToRestore}
              onDelete={setToDelete}
            />
            {result ? (
              <DataTablePagination
                page={page}
                limit={limit}
                total={result.meta.total}
                onPageChange={(next) => update({ page: next })}
                onLimitChange={(next) => update({ limit: next })}
              />
            ) : null}
          </AsyncState>
        </CardContent>
      </Card>

      <Card className="mt-6 border-destructive/40" aria-labelledby="danger-zone-title">
        <CardHeader>
          <CardTitle id="danger-zone-title">Danger zone</CardTitle>
          <CardDescription>
            Reset all data to start over with an empty clinic. Only your account, the backups and
            the settings are kept, and a safety backup is taken first.
          </CardDescription>
          <CardAction>
            <Button variant="destructive" onClick={() => setResetOpen(true)} disabled={isBusy}>
              <DatabaseZap aria-hidden />
              Reset all data
            </Button>
          </CardAction>
        </CardHeader>
      </Card>

      <NewBackupDialog
        open={isCreateOpen}
        isPending={run.isPending}
        onClose={() => setCreateOpen(false)}
        onCreate={(chosen) => run.mutate({ format: chosen })}
      />
      <RestoreBackupDialog
        backup={toRestore}
        isPending={restore.isPending}
        onClose={() => setToRestore(null)}
        onConfirm={(backup) => restore.mutate(backup)}
      />
      <ResetDataDialog
        open={isResetOpen}
        isPending={resetAll.isPending}
        onClose={() => setResetOpen(false)}
        onConfirm={(input) => resetAll.mutate(input)}
      />
      <DeleteBackupDialog
        backup={toDelete}
        isPending={remove.isPending}
        onClose={() => setToDelete(null)}
        onConfirm={(backup) => remove.mutate(backup)}
      />
    </PageContainer>
  )
}
