import { type ReactNode, useId, useState } from 'react'
import { cn } from 'cn'
import { ChevronDown } from 'lucide-react'

import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

const storageKey = (id: string) => `clinic.settings.collapsed.${id}`

/** Remembered per browser only — losing it just reopens the section. */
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
    // Storage blocked (private mode): the section still toggles, it just isn't remembered.
  }
}

type SettingsSectionProps = {
  /** Stable key for remembering the open/closed state. */
  id: string
  title: string
  description?: ReactNode
  action?: ReactNode
  /** The body — usually a `CardContent`. */
  children: ReactNode
}

/**
 * A Settings card whose body folds away smoothly: the title toggles it, the height animates via
 * a `grid-template-rows` 0fr↔1fr transition (no measuring), and a closed body is `inert`.
 */
export function SettingsSection({
  id,
  title,
  description,
  action,
  children,
}: SettingsSectionProps) {
  const [isOpen, setIsOpen] = useState(() => !readCollapsed(id))
  const bodyId = useId()

  function toggle() {
    setIsOpen((open) => {
      writeCollapsed(id, open)
      return !open
    })
  }

  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>
          <h2>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={bodyId}
              onClick={toggle}
              className="-mx-1 flex items-center gap-1.5 rounded-md px-1 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <ChevronDown
                aria-hidden
                className={cn(
                  'size-4 text-muted-foreground transition-transform duration-300 motion-reduce:transition-none',
                  // Closed: points to the reading end (right in LTR, left in RTL).
                  !isOpen && '-rotate-90 rtl:rotate-90',
                )}
              />
              {title}
            </button>
          </h2>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {action ? <CardAction>{action}</CardAction> : null}
      </CardHeader>

      <div
        id={bodyId}
        inert={!isOpen}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-300 ease-in-out motion-reduce:transition-none',
          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-(--card-spacing)">{children}</div>
        </div>
      </div>
    </Card>
  )
}
