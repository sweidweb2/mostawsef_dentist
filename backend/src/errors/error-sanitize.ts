/**
 * Error text that is safe to write to logs and the `error_logs` table.
 *
 * Prisma error messages quote the failing query and can include column values (patient data
 * once clinical modules exist). For those, keep only the error class + Prisma code, and drop the
 * message from the stack's first line. Other messages are kept but length-capped.
 */
const MAX_MESSAGE_LENGTH = 500
const MAX_STACK_LENGTH = 4000

export type SafeErrorInfo = {
  name: string
  message: string
  stack: string | null
}

function isPrismaError(error: Error): boolean {
  return (
    error.name.startsWith('PrismaClient') ||
    error.constructor?.name?.startsWith('PrismaClient') === true
  )
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

export function describeError(error: unknown): SafeErrorInfo {
  if (!(error instanceof Error)) {
    return { name: 'NonError', message: 'Non-error value thrown', stack: null }
  }

  if (isPrismaError(error)) {
    const code = (error as { code?: unknown }).code
    const message = typeof code === 'string' ? `${error.name} ${code}` : error.name
    const frames = (error.stack ?? '')
      .split('\n')
      .filter((line) => line.trimStart().startsWith('at '))
      .join('\n')
    return {
      name: error.name,
      message,
      stack: frames ? truncate(`${message}\n${frames}`, MAX_STACK_LENGTH) : null,
    }
  }

  return {
    name: error.name,
    message: truncate(error.message, MAX_MESSAGE_LENGTH),
    stack: error.stack ? truncate(error.stack, MAX_STACK_LENGTH) : null,
  }
}
