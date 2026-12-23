import { Eye, History } from 'lucide-react'

import { formatDateTime, TableBodyState } from '@/components/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ActivityLogListItem } from '@/services/activityLogs'

import { actorLabel, entityLabel } from '../activityLabels'
import { OutcomeBadge } from './OutcomeBadge'

const COLUMNS = 7
const SKELETON_ROWS = 6

type ActivityLogsTableProps = {
  rows: ActivityLogListItem[] | undefined
  isLoading: boolean
  onOpen: (log: ActivityLogListItem) => void
}

export function ActivityLogsTable({ rows, isLoading, onOpen }: ActivityLogsTableProps) {
  return (
    <Table aria-label="Activity logs" aria-busy={isLoading}>
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Action</TableHead>
          <TableHead>Outcome</TableHead>
          <TableHead>User</TableHead>
          <TableHead>Record</TableHead>
          <TableHead>IP</TableHead>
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
        emptyIcon={History}
        emptyText={'No activity matches these filters.'}
      >
        {(items) =>
          items.map((log) => (
            <TableRow key={log.id}>
              <TableCell className="text-muted-foreground tabular-nums">
                {formatDateTime(log.createdAt)}
              </TableCell>
              <TableCell>
                <Badge variant="outline" className="font-mono">
                  {log.action}
                </Badge>
              </TableCell>
              <TableCell>
                <OutcomeBadge outcome={log.outcome} />
              </TableCell>
              <TableCell className="max-w-56 truncate">{actorLabel(log)}</TableCell>
              <TableCell className="text-muted-foreground">{entityLabel(log) ?? '—'}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {log.ip ?? '—'}
              </TableCell>
              <TableCell className="text-end">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`View details of ${log.action}`}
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
