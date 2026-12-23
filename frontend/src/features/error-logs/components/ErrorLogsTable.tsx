import { Eye, ShieldCheck } from 'lucide-react'

import { formatDateTime, TableBodyState } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ErrorLogListItem } from '@/services/errorLogs'

import { requestLine, SOURCE_LABELS } from '../errorLabels'
import { SeverityBadge, StateBadge } from './ErrorBadges'

const COLUMNS = 7
const SKELETON_ROWS = 6

type ErrorLogsTableProps = {
  rows: ErrorLogListItem[] | undefined
  isLoading: boolean
  onOpen: (log: ErrorLogListItem) => void
}

export function ErrorLogsTable({ rows, isLoading, onOpen }: ErrorLogsTableProps) {
  return (
    <Table aria-label="System errors" aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Severity</TableHead>
          <TableHead>Source</TableHead>
          <TableHead>Error</TableHead>
          <TableHead>Where</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="w-12 text-end">
            <span className="sr-only">Details</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBodyState
        rows={rows}
        isLoading={isLoading}
        columns={COLUMNS}
        skeletonRows={SKELETON_ROWS}
        emptyIcon={ShieldCheck}
        emptyText={'No errors match these filters.'}
      >
        {(items) =>
          items.map((log) => (
            <TableRow key={log.id}>
              <TableCell className="text-muted-foreground tabular-nums">
                {formatDateTime(log.createdAt)}
              </TableCell>
              <TableCell>
                <SeverityBadge severity={log.severity} />
              </TableCell>
              <TableCell className="text-muted-foreground">{SOURCE_LABELS[log.source]}</TableCell>
              <TableCell className="max-w-80">
                <p className="truncate font-medium" title={log.message}>
                  {log.message}
                </p>
                {log.code || log.name ? (
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {[log.name, log.code].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
              </TableCell>
              <TableCell className="max-w-56 truncate font-mono text-xs text-muted-foreground">
                {requestLine(log) ?? '—'}
                {log.status ? ` → ${log.status}` : ''}
              </TableCell>
              <TableCell>
                <StateBadge resolved={log.resolvedAt !== null} />
              </TableCell>
              <TableCell className="text-end">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`View details of ${log.message}`}
                        onClick={() => onOpen(log)}
                      />
                    }
                  >
                    <Eye aria-hidden />
                  </TooltipTrigger>
                  <TooltipContent>View details</TooltipContent>
                </Tooltip>
              </TableCell>
            </TableRow>
          ))
        }
      </TableBodyState>
    </Table>
  )
}
