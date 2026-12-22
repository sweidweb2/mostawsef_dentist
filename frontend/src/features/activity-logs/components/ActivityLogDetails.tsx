import { CodeBlock, DetailList, formatDateTime } from '@/components/data-table'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import type { ActivityLog } from '@/services/activityLogs'

import { actorLabel } from '../activityLabels'
import { OutcomeBadge } from './OutcomeBadge'

type ActivityLogDetailsProps = {
  log: ActivityLog | null
  onClose: () => void
}

/** Side panel with every field of one activity record. */
export function ActivityLogDetails({ log, onClose }: ActivityLogDetailsProps) {
  return (
    <Sheet open={log !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {log ? (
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
                  { label: 'Device', value: log.userAgent },
                  { label: 'Request ID', value: log.requestId, mono: true },
                  { label: 'Log ID', value: log.id, mono: true },
                ]}
              />
              {log.meta ? (
                <section className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">Context</h3>
                  <CodeBlock label="Context">{JSON.stringify(log.meta, null, 2)}</CodeBlock>
                </section>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
