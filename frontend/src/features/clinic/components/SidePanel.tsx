import { type ComponentType, type KeyboardEvent, type ReactNode, useEffect, useState } from 'react'
import { cn } from 'cn'
import { ArrowLeft, ChevronDown, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'

/*
 * A page's side panel ("side peek"): part of the layout, not an overlay. From `md` up it is always
 * there beside the page's main view (empty: a placeholder); below `md` it shows only with content,
 * as a full-width sheet over the main view.
 * Content is a stack of steps (a form, then e.g. "Add work"), each with a sticky header, a body
 * that scrolls on its own and an optional sticky footer. Unsaved edits: `useUnsavedChanges.tsx`.
 */

type SidePanelProps = {
  /** Accessible name of the panel (`complementary` landmark). */
  label: string
  /** Escape inside the panel calls it (the page guards unsaved changes). */
  onClose?: () => void
  /** Nothing chosen yet: shows `SidePanelPlaceholder`, and only from `md` up. */
  empty?: boolean
  children: ReactNode
}

/**
 * The panel itself. Its parent is a `relative flex` row with the main view first; the panel
 * stays on the physical right in both languages (the clinic's choice), so the parent row is
 * reversed in RTL.
 */
export function SidePanel({ label, onClose, empty = false, children }: SidePanelProps) {
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!onClose) return
    // Popups (selects, date pickers, confirmations) render in portals and handle their own Escape;
    // only a key pressed in the panel's own content closes it.
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (!event.currentTarget.contains(event.target as Node)) return
    event.preventDefault()
    onClose()
  }
  return (
    <aside
      aria-label={label}
      onKeyDown={onKeyDown}
      data-state={empty ? 'empty' : 'open'}
      className={cn(
        'absolute inset-0 z-20 min-h-0 flex-col bg-background text-sm md:static md:z-auto md:flex md:w-[26rem] md:shrink-0 md:border-l md:border-border lg:w-[32rem] xl:w-[36rem]',
        empty ? 'hidden' : 'flex',
      )}
    >
      {children}
    </aside>
  )
}

/** One step of the panel; the steps under the top one stay mounted (their input is kept). */
export function SidePanelStep({
  active = true,
  children,
}: {
  active?: boolean
  children: ReactNode
}) {
  return <div className={cn('min-h-0 flex-1 flex-col', active ? 'flex' : 'hidden')}>{children}</div>
}

type SidePanelHeaderProps = {
  title: ReactNode
  description?: ReactNode
  /** Next to the title, e.g. a status badge. */
  badge?: ReactNode
  /** A sub-step: the back button returns to the step below. */
  onBack?: () => void
  /** The close button (none when there is nothing to close). */
  onClose?: () => void
  /** Under the title row, still sticky (e.g. tabs). */
  children?: ReactNode
}

export function SidePanelHeader({
  title,
  description,
  badge,
  onBack,
  onClose,
  children,
}: SidePanelHeaderProps) {
  const { t } = useI18n()
  return (
    <header className="flex shrink-0 flex-col gap-3 border-b border-border px-4 py-3">
      <div className="flex items-start gap-2">
        {onBack ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('common.back')}
            title={t('common.back')}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden className="rtl:-scale-x-100" />
          </Button>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-heading text-base font-medium">{title}</h2>
            {badge}
          </div>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('common.close')}
            title={t('common.close')}
            onClick={onClose}
          >
            <X aria-hidden />
          </Button>
        ) : null}
      </div>
      {children}
    </header>
  )
}

/**
 * The step's content: scrolls on its own between the sticky header and footer (wheel, touch and
 * keyboard), without showing a scrollbar.
 */
export function SidePanelBody({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
      <div className={cn('flex flex-col gap-4 px-4 py-4', className)}>{children}</div>
    </div>
  )
}

/**
 * What an empty panel shows: its title, and the shape of the details to come (still, not pulsing:
 * nothing is loading). `hint` is for screen readers.
 */
export function SidePanelPlaceholder({ title, hint }: { title: ReactNode; hint: string }) {
  const bars = (widths: string[]) =>
    widths.map((w) => <Skeleton key={w} className={cn('h-8 animate-none', w)} />)
  return (
    <>
      <SidePanelHeader title={title} />
      <div className="flex flex-col gap-6 px-4 py-4" data-testid="side-panel-placeholder">
        <p className="sr-only">{hint}</p>
        {[['w-full'], ['w-full', 'w-2/3', 'w-1/2'], ['w-full']].map((group, i) => (
          <div key={i} aria-hidden className="flex flex-col gap-3">
            <Skeleton className="h-4 w-28 animate-none" />
            {bars(group)}
          </div>
        ))}
      </div>
    </>
  )
}

/** Sticky actions at the bottom of a step. */
export function SidePanelFooter({ children }: { children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/50 px-4 py-3">
      {children}
    </div>
  )
}

type PanelSectionProps = {
  title: ReactNode
  /** Opens the section (e.g. when a field in it fails validation). */
  forceOpen?: boolean
  /** Starts folded away when false (open by default). */
  defaultOpen?: boolean
  /** Beside the title, e.g. an "Add" button. */
  actions?: ReactNode
  children: ReactNode
}

/** A collapsible group of the step's content; its fields stay mounted while closed. */
export function PanelSection({
  title,
  forceOpen = false,
  defaultOpen = true,
  actions,
  children,
}: PanelSectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => {
    if (forceOpen) setOpen(true)
  }, [forceOpen])
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex flex-col gap-3 border-b border-border pb-4 last:border-b-0 last:pb-0"
    >
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1">
          <CollapsibleTrigger
            type="button"
            className="flex w-full items-center gap-1.5 rounded-md text-start text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ChevronDown
              aria-hidden
              className={cn(
                'size-4 shrink-0 text-muted-foreground transition-transform',
                !open && '-rotate-90 rtl:rotate-90',
              )}
            />
            {title}
          </CollapsibleTrigger>
        </h3>
        {actions}
      </div>
      <CollapsibleContent keepMounted className="flex flex-col gap-4">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** A section of a step shown one at a time (picked in `SidePanelSectionNav`); stays mounted. */
export function SidePanelSection({
  id,
  title,
  active,
  actions,
  children,
}: {
  /** The nav's tab points at it (`aria-controls`). */
  id: string
  title: ReactNode
  active: boolean
  /** Beside the title, e.g. an "Add" button. */
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} role="tabpanel" hidden={!active} className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-medium">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  )
}

export type SidePanelNavItem<T extends string> = {
  id: T
  label: string
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  /** The section's `SidePanelSection` id. */
  panelId: string
  /** A field in it failed validation: marked with a dot. */
  invalid?: boolean
  /** Locked: shown but can't be opened (arrow keys skip it). Never the selected one. */
  disabled?: boolean
  /** Why it is locked (the icon's tooltip). */
  disabledHint?: string
}

/**
 * The bar of section icons along the panel's outer edge: one section of the step shows at a time.
 * Arrow keys move between the icons (a vertical tab list).
 */
export function SidePanelSectionNav<T extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: SidePanelNavItem<T>[]
  value: T
  onChange: (id: T) => void
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const at = items.findIndex((item) => item.id === value)
    // The next icon that can be opened (locked ones are skipped).
    let next = items[at]!
    for (let i = 1; i <= items.length; i++) {
      const candidate = items[(at + step * i + items.length * i) % items.length]!
      if (!candidate.disabled) {
        next = candidate
        break
      }
    }
    onChange(next.id)
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-section="${next.id}"]`)?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation="vertical"
      onKeyDown={onKeyDown}
      className="flex shrink-0 flex-col items-center gap-1 border-l border-border bg-muted/40 px-1.5 py-3"
    >
      {items.map(
        ({ id, label: itemLabel, icon: Icon, panelId, invalid, disabled, disabledHint }) => {
          const selected = id === value
          return (
            <button
              key={id}
              type="button"
              role="tab"
              data-section={id}
              aria-selected={selected}
              aria-controls={panelId}
              title={disabled && disabledHint ? `${itemLabel} · ${disabledHint}` : itemLabel}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              aria-disabled={disabled || undefined}
              onClick={() => onChange(id)}
              className={cn(
                'relative flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
                selected && 'bg-background text-foreground shadow-xs ring-1 ring-border',
                disabled &&
                  'cursor-not-allowed opacity-40 hover:bg-transparent hover:text-muted-foreground',
              )}
            >
              <Icon className="size-4" aria-hidden />
              {/* Named by text, not `aria-label`: the section's field labels stay unique. */}
              <span className="sr-only">{itemLabel}</span>
              {invalid ? (
                <span
                  aria-hidden
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-destructive"
                />
              ) : null}
            </button>
          )
        },
      )}
    </div>
  )
}
