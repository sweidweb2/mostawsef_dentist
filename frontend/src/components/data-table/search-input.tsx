import { useEffect, useState } from 'react'
import { cn } from 'cn'
import { SearchIcon } from 'lucide-react'

import { Input } from '@/components/ui/input'

type SearchInputProps = {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label?: string
  /** Wait this long after the last keystroke before reporting. */
  debounceMs?: number
  className?: string
}

/** Search box that reports after typing pauses — one request per search, not per key. */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  label = 'Search',
  debounceMs = 350,
  className,
}: SearchInputProps) {
  const [draft, setDraft] = useState(value)
  const [synced, setSynced] = useState(value)

  // Outside change (filters reset, back button): adopt it.
  if (value !== synced) {
    setSynced(value)
    setDraft(value)
  }

  useEffect(() => {
    if (draft === value) return
    const timer = setTimeout(() => onChange(draft.trim()), debounceMs)
    return () => clearTimeout(timer)
  }, [draft, value, onChange, debounceMs])

  return (
    <div className={cn('relative', className)}>
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        className="pl-8"
      />
    </div>
  )
}
