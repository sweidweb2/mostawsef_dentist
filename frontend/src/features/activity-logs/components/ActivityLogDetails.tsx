import { useQuery } from '@tanstack/react-query'

import { CodeBlock, DetailList, formatDateTime } from '@/components/data-table'
import { AsyncState } from '@/components/feedback'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { queryKeys } from '@/lib/query'
import { type ActivityLogListItem, getActivityLog } from '@/services/activityLogs'

import { actorLabel } from '../activityLabels'
import { OutcomeBadge } from './OutcomeBadge'

type ActivityLogDetailsProps = {
  log: ActivityLogListItem | null
  onClose: () => void
}

/** Side panel with every field of one activity record. */
export function ActivityLogDetails({ log, onClose }: ActivityLogDetailsProps) {
  return (
    <Sheet open={log !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {log ? <ActivityLogPanel key={log.id} row={log} /> : null}
      </SheetContent>
    </Sheet>
  )
}

/** The list row shows at once; the detail request adds the context and the device. */
function ActivityLogPanel({ row }: { row: ActivityLogListItem }) {
  const detail = useQuery({
    queryKey: queryKeys.activityLogs.detail(row.id),
    queryFn: ({ signal }) => getActivityLog(row.id, signal),
  })
  const full = detail.data
  const log = full ?? row

  return (
    <>
      <SheetHeader>
        <SheetTitle className="font-mono">{log.action}</SheetTitle>
        <SheetDescription>{formatDateTime(log.createdAt)}</SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-5 px-4 pb-6">
        <DetailList
          items={[
            { label: 'Outcome', value: <OutcomeBadge outcome={log.outcome} /> },
            { label: 'User', value: actorLabel(log) },
            { label: 'Role', value: log.user?.role },
            { label: 'Record type', value: log.entity },
            { label: 'Record ID', value: log.entityId, mono: true },
            { label: 'IP address', value: log.ip, mono: true },
            { label: 'Device', value: full ? full.userAgent : detail.isPending ? '…' : null },
            { label: 'Request ID', value: log.requestId, mono: true },
            { label: 'Log ID', value: log.id, mono: true },
          ]}
        />
        {/* A failed detail request says so (with a retry) instead of looking like "no context". */}
        <AsyncState
          isLoading={detail.isPending}
          error={detail.isError && !detail.isFetching ? detail.error : undefined}
          onRetry={() => void detail.refetch()}
          loadingFallback={<Skeleton className="h-24 w-full" aria-label="Loading details" />}
        >
          {full?.meta ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Context</h3>
              <CodeBlock label="Context">{JSON.stringify(full.meta, null, 2)}</CodeBlock>
            </section>
          ) : null}
        </AsyncState>
      </div>
    </>
  )
}
