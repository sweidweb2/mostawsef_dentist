import { useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { toast } from 'sonner'

import { Field, FieldLabel } from '@/components/forms'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

type RecoveryCodePanelProps = {
  title: string
  code: string
  onContinue: () => void
}

/**
 * Shows a new one-time recovery code. It is never shown again (the server keeps only its
 * hash), so Continue stays disabled until the owner confirms they wrote it down.
 */
export function RecoveryCodePanel({ title, code, onContinue }: RecoveryCodePanelProps) {
  const [isSaved, setIsSaved] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      toast.success('Recovery code copied')
    } catch {
      toast.error('Could not copy. Write the code down by hand.')
    }
  }

  return (
    <div className="w-full max-w-sm space-y-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">
          This is your recovery code. If you forget your password, it is the only way to set a new
          one. Write it on paper and keep it somewhere safe. It will not be shown again.
        </p>
      </div>

      <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3">
        <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <code
          data-testid="recovery-code"
          className="flex-1 font-mono text-lg font-semibold tracking-wider select-all"
          dir="ltr"
        >
          {code}
        </code>
        <Button type="button" variant="ghost" size="icon" aria-label="Copy" onClick={copy}>
          <Copy aria-hidden />
        </Button>
      </div>

      <Field orientation="horizontal">
        <Checkbox
          id="recovery-code-saved"
          checked={isSaved}
          onCheckedChange={(checked) => setIsSaved(checked === true)}
        />
        <FieldLabel htmlFor="recovery-code-saved" className="font-normal">
          I wrote the recovery code down
        </FieldLabel>
      </Field>

      <Button type="button" className="w-full" disabled={!isSaved} onClick={onContinue}>
        Continue
      </Button>
    </div>
  )
}
