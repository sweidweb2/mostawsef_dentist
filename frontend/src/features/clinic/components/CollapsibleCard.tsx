import { type ReactNode, useId, useState } from 'react'
import { cn } from 'cn'
import { ChevronDown, type LucideIcon } from 'lucide-react'

const storageKey = (id: string) => `clinic.collapsed.${id}`

/** Remembered per browser only — losing it just reopens the card. */
function readCollapsed(id: string): boolean {
  try {
    return localStorage.getItem(storageKey(id)) === '1'
  } catch {
    return false
  }
}

function writeCollapsed(id: string, collapsed: boolean) {
  try {
    if (collapsed) localStorage.setItem(storageKey(id), '1')
    else localStorage.removeItem(storageKey(id))
  } catch {
    // Storage blocked (private mode): the card still toggles, it just isn't remembered.
  }
}

type CollapsibleCardProps = {
  /** Stable key for remembering the open/closed state (e.g. `accounting.works`). */
  id: string
  title: string
  icon?: LucideIcon
  /** Short facts next to the title (a count, sums); stays visible when the card is closed. */
  summary?: ReactNode
  /** The body — usually a table, flush with the card's border. */
  children: ReactNode
  /** Under the body, separated by a line (e.g. pagination). Folds away with it. */
  footer?: ReactNode
  className?: string
}

/**
 * A bordered card with a tinted header bar whose title folds the body away: the height animates
 * via a `grid-template-rows` 0fr↔1fr transition (no measuring), and a closed body is `inert`.
 * Tables inside sit flush with the border, so several read as one family.
 */
export function CollapsibleCard({
  id,
  title,
  icon: Icon,
  summary,
  children,
  footer,
  className,
}: CollapsibleCardProps) {
  const [isOpen, setIsOpen] = useState(() => !readCollapsed(id))
  const bodyId = useId()

  function toggle() {
    setIsOpen((open) => {
      writeCollapsed(id, open)
      return !open
    })
  }

  return (
    <section
      aria-label={title}
      className={cn('overflow-hidden rounded-xl border bg-card text-card-foreground', className)}
    >
      <header
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-muted/60 px-4 py-2.5 transition-[border-color] duration-300',
          isOpen ? 'border-b' : 'border-b border-transparent',
        )}
      >
        <h2 className="text-sm font-semibold">
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={bodyId}
            onClick={toggle}
            className="-mx-1 flex items-center gap-2 rounded-md px-1 py-0.5 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ChevronDown
              aria-hidden
              className={cn(
                'size-4 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none',
                // Closed: points to the reading end (right in LTR, left in RTL).
                !isOpen && '-rotate-90 rtl:rotate-90',
              )}
            />
            {Icon ? <Icon aria-hidden className="size-4 text-muted-foreground" /> : null}
            {title}
          </button>
        </h2>
        {summary ? (
          <div className="text-sm text-muted-foreground tabular-nums">{summary}</div>
        ) : null}
      </header>

      <div
        id={bodyId}
        inert={!isOpen}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-300 ease-in-out motion-reduce:transition-none',
          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        {/* A table's outer columns line up with the header's text. */}
        <div className="min-h-0 overflow-hidden [&_td:first-child]:ps-4 [&_td:last-child]:pe-4 [&_th:first-child]:ps-4 [&_th:last-child]:pe-4">
          {children}
          {footer ? <div className="border-t px-4 py-2">{footer}</div> : null}
        </div>
      </div>
    </section>
  )
}
