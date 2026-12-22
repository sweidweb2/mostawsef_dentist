import type { ErrorSeverity, ErrorSource } from '@/services/errorLogs'

export const SOURCE_LABELS: Record<ErrorSource, string> = {
  API: 'Server (API)',
  CLIENT: 'Screen (client)',
  JOB: 'Background job',
  PROCESS: 'Process crash',
}

export const SEVERITY_LABELS: Record<ErrorSeverity, string> = {
  WARNING: 'Warning',
  ERROR: 'Error',
  CRITICAL: 'Critical',
}

export const STATE_LABELS = { open: 'Open', resolved: 'Resolved' } as const

export function optionsOf<K extends string>(labels: Record<K, string>) {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }))
}

/** `GET /api/v1/x` style request line, or null for errors outside a request. */
export function requestLine(log: { method: string | null; path: string | null }): string | null {
  if (!log.path) return null
  return log.method ? `${log.method} ${log.path}` : log.path
}
