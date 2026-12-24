import * as React from 'react'
import { cn } from 'cn'

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field'

/**
 * Domain-agnostic form shell. Pair with Field* primitives (shadcn base-nova)
 * instead of the legacy react-hook-form Form wrapper.
 *
 * Once the user types in it, the form carries `data-dirty`: the desktop app looks for it before
 * restarting to install an update, so it can warn about work that may not be saved yet.
 */
function Form({ className, onInput, onReset, ...props }: React.ComponentProps<'form'>) {
  return (
    <form
      data-slot="form"
      className={cn('flex flex-col gap-6', className)}
      {...props}
      onInput={(event) => {
        event.currentTarget.dataset.dirty = 'true'
        onInput?.(event)
      }}
      onReset={(event) => {
        delete event.currentTarget.dataset.dirty
        onReset?.(event)
      }}
    />
  )
}

export {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
  Form,
}
