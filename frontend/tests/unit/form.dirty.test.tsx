/**
 * The shared Form marks itself `data-dirty` once the user types (the desktop app checks for it
 * before restarting to install an update) and keeps the caller's own handlers working.
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Form } from '@/components/forms'

describe('Form dirty marker', () => {
  it('is clean until the user types, then dirty; reset clears it', async () => {
    const user = userEvent.setup()
    const onInput = vi.fn()
    render(
      <Form aria-label="patient" onInput={onInput}>
        <input aria-label="name" />
        <button type="reset">Reset</button>
      </Form>,
    )
    const form = screen.getByRole('form', { name: 'patient' })
    expect(form).not.toHaveAttribute('data-dirty')

    await user.type(screen.getByLabelText('name'), 'Ali')
    expect(form).toHaveAttribute('data-dirty', 'true')
    expect(onInput).toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(form).not.toHaveAttribute('data-dirty')
  })
})
