import { Eye, ShieldCheck } from 'lucide-react'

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
import type { ErrorLog } from '@/services/errorLogs'

import { requestLine, SOURCE_LABELS } from '../errorLabels'
import { SeverityBadge, StateBadge } from './ErrorBadges'

const COLUMNS = 7
const SKELETON_ROWS = 6

type ErrorLogsTableProps = {
  rows: ErrorLog[] | undefined
  isLoading: boolean
  onOpen: (log: ErrorLog) => void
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
          <TableHead className="w-12 text-right">
            <span className="sr-only">Details</span>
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
              <ShieldCheck className="mx-auto mb-2 size-6" aria-hidden />
              No errors match these filters.
            </TableCell>
          </TableRow>
        ) : (
          rows.map((log) => (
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
              <TableCell className="text-right">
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
        )}
      </TableBody>
    </Table>
  )
}
