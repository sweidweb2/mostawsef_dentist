import { Archive, ArchiveRestore, Download, RotateCcw, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'

import { formatDateTime } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Backup } from '@/services/backups'

import { formatBytes, TRIGGER_LABELS } from '../backupLabels'
import { FormatBadge, StatusBadge } from './BackupBadges'

const COLUMNS = 7
const SKELETON_ROWS = 5

type BackupsTableProps = {
  rows: Backup[] | undefined
  isLoading: boolean
  /** A backup is being taken: "Run again" waits. */
  isBusy: boolean
  onDownload: (backup: Backup) => void
  onRerun: (backup: Backup) => void
  onRestore: (backup: Backup) => void
  onDelete: (backup: Backup) => void
}

function RowAction({
  label,
  hint,
  disabled,
  onClick,
  children,
}: {
  label: string
  hint: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          // A disabled button gets no pointer events; the span keeps the tooltip working.
          <span className="inline-flex" />
        }
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

function duration(backup: Backup): string | null {
  if (!backup.finishedAt) return null
  const ms = new Date(backup.finishedAt).getTime() - new Date(backup.startedAt).getTime()
  return ms < 1000 ? `${Math.max(ms, 0)} ms` : `${(ms / 1000).toFixed(1)} s`
}

export function BackupsTable({
  rows,
  isLoading,
  isBusy,
  onDownload,
  onRerun,
  onRestore,
  onDelete,
}: BackupsTableProps) {
  return (
    <Table aria-label="Backups" aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead>Started</TableHead>
          <TableHead>Format</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-end">Size</TableHead>
          <TableHead>Contents</TableHead>
          <TableHead>By</TableHead>
          <TableHead className="text-end">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={isLoading && rows ? 'opacity-60 transition-opacity' : undefined}>
        {!rows ? (
          Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <TableRow key={i}>
              <TableCell colSpan={COLUMNS}>
                <Skeleton className="h-6 w-full" />
              </TableCell>
            </TableRow>
          ))
        ) : rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={COLUMNS} className="h-32 text-center text-muted-foreground">
              <Archive className="mx-auto mb-2 size-6" aria-hidden />
              No backups yet. Create one to keep a copy of all clinic data.
            </TableCell>
          </TableRow>
        ) : (
          rows.map((backup) => {
            const took = duration(backup)
            const canDownload = backup.status === 'SUCCEEDED' && backup.fileAvailable
            return (
              <TableRow key={backup.id}>
                <TableCell className="tabular-nums">
                  <p>{formatDateTime(backup.startedAt)}</p>
                  <p className="text-xs text-muted-foreground">
                    {TRIGGER_LABELS[backup.trigger]}
                    {took ? ` · took ${took}` : ''}
                  </p>
                </TableCell>
                <TableCell>
                  <FormatBadge format={backup.format} />
                </TableCell>
                <TableCell className="max-w-64">
                  <StatusBadge status={backup.status} />
                  {backup.error ? (
                    <p className="mt-1 truncate text-xs text-destructive" title={backup.error}>
                      {backup.error}
                    </p>
                  ) : null}
                  {backup.status === 'SUCCEEDED' && !backup.fileAvailable ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      File not found (deleted, moved, or drive not connected)
                    </p>
                  ) : null}
                  <p
                    className="mt-1 truncate font-mono text-xs text-muted-foreground"
                    title={backup.directory}
                  >
                    {backup.directory}
                  </p>
                  {backup.usedFallback ? (
                    <p className="text-xs text-action-warning">
                      Saved to a fallback folder (backup folder unavailable)
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="text-end text-muted-foreground tabular-nums">
                  {backup.sizeBytes === null ? '—' : formatBytes(backup.sizeBytes)}
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums">
                  {backup.tableCount === null
                    ? '—'
                    : `Tables: ${backup.tableCount.toLocaleString()} · Rows: ${(backup.rowCount ?? 0).toLocaleString()}`}
                </TableCell>
                <TableCell className="max-w-48 truncate text-muted-foreground">
                  {backup.createdBy?.email ?? '—'}
                </TableCell>
                <TableCell className="text-end whitespace-nowrap">
                  <RowAction
                    label={`Download ${backup.fileName}`}
                    hint={canDownload ? 'Download' : 'No file to download'}
                    disabled={!canDownload}
                    onClick={() => onDownload(backup)}
                  >
                    <Download aria-hidden />
                  </RowAction>
                  <RowAction
                    label={`Run ${backup.fileName} again`}
                    hint="Run again (same format)"
                    disabled={isBusy}
                    onClick={() => onRerun(backup)}
                  >
                    <RotateCcw aria-hidden />
                  </RowAction>
                  <RowAction
                    label={`Restore ${backup.fileName}`}
                    hint={canDownload ? 'Restore this backup' : 'No file to restore'}
                    disabled={!canDownload || isBusy}
                    onClick={() => onRestore(backup)}
                  >
                    <ArchiveRestore aria-hidden />
                  </RowAction>
                  <RowAction
                    label={`Delete ${backup.fileName}`}
                    hint="Delete"
                    disabled={backup.status === 'RUNNING' && isBusy}
                    onClick={() => onDelete(backup)}
                  >
                    <Trash2 aria-hidden />
                  </RowAction>
                </TableCell>
              </TableRow>
            )
          })
        )}
      </TableBody>
    </Table>
  )
}
