import { cn } from 'cn'
import type { ReactNode } from 'react'

export type DetailItem = { label: string; value: ReactNode; mono?: boolean }

/** Label / value pairs for a record's details panel. Empty values show a dash. */
export function DetailList({ items, className }: { items: DetailItem[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm', className)}>
      {items.map((item) => (
        <div key={item.label} className="contents">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className={cn('min-w-0 break-words', item.mono && 'font-mono text-xs leading-5')}>
            {item.value === null || item.value === undefined || item.value === ''
              ? '—'
              : item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Pretty-printed JSON / long text (stack traces) in a scrollable block. */
export function CodeBlock({ children, label }: { children: string; label: string }) {
  return (
    <pre
      aria-label={label}
      dir="ltr"
      className="max-h-72 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-words"
    >
      {children}
    </pre>
  )
}
