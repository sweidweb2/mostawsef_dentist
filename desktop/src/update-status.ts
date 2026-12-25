/**
 * What the updater is doing, in a form the portal's Settings page can show (via preload →
 * `window.desktop.updates.status()`). Pure: `updater.ts` feeds it electron-updater's events.
 */

export type UpdateState =
  /** Not an installed build (dev run): electron-updater is off. */
  | { kind: 'unsupported' }
  /** No check since the app started. */
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date' }
  | { kind: 'downloading'; version: string; percent: number }
  /** Downloaded and verified: installs on "Install" / "Restart now", or when the app quits. */
  | { kind: 'ready'; version: string }
  /** The app is stopping its services and handing over to the installer. */
  | { kind: 'installing'; version: string }
  | { kind: 'error'; message: string }

export type UpdateStatus = {
  currentVersion: string
  /** When the last check started (ISO), automatic or from the button; null: none yet. */
  lastCheckedAt: string | null
  /** True when that check came from the "Check for updates" button. */
  lastCheckManual: boolean
  state: UpdateState
}

/** electron-updater errors can carry a whole HTTP body: keep the first line, capped. */
const MAX_MESSAGE = 200

export function shortError(message: string): string {
  const firstLine = message.split(/\r?\n/, 1)[0]?.trim() || 'Unknown error'
  return firstLine.length > MAX_MESSAGE ? `${firstLine.slice(0, MAX_MESSAGE - 1)}…` : firstLine
}

export class UpdateStatusTracker {
  private status: UpdateStatus

  constructor(currentVersion: string, supported: boolean) {
    this.status = {
      currentVersion,
      lastCheckedAt: null,
      lastCheckManual: false,
      state: supported ? { kind: 'idle' } : { kind: 'unsupported' },
    }
  }

  snapshot(): UpdateStatus {
    return { ...this.status, state: { ...this.status.state } }
  }

  /** A download already waiting (or installing) is never hidden by a later check. */
  private get settled(): boolean {
    const { kind } = this.status.state
    return kind === 'ready' || kind === 'installing' || kind === 'unsupported'
  }

  checking(manual: boolean, now: Date): void {
    if (this.status.state.kind === 'unsupported') return
    this.status.lastCheckedAt = now.toISOString()
    this.status.lastCheckManual = manual
    if (!this.settled && this.status.state.kind !== 'downloading') {
      this.status.state = { kind: 'checking' }
    }
  }

  available(version: string): void {
    if (this.settled) return
    this.status.state = { kind: 'downloading', version, percent: 0 }
  }

  progress(percent: number): void {
    const state = this.status.state
    if (state.kind !== 'downloading') return
    const clamped = Math.max(0, Math.min(100, Math.round(percent)))
    this.status.state = { ...state, percent: clamped }
  }

  notAvailable(): void {
    if (this.settled) return
    this.status.state = { kind: 'up-to-date' }
  }

  downloaded(version: string): void {
    if (this.status.state.kind === 'installing') return
    this.status.state = { kind: 'ready', version }
  }

  /** Offline during a later check must not lose an update that is already downloaded. */
  failed(message: string): void {
    if (this.settled) return
    this.status.state = { kind: 'error', message: shortError(message) }
  }

  installing(version: string): void {
    this.status.state = { kind: 'installing', version }
  }
}
