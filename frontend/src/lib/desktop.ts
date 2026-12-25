/**
 * The desktop shell's bridge (`window.desktop`, from desktop/src/preload.ts). Absent in a normal
 * browser and in older shells: always feature-detect, and keep the web build working without it.
 */
export type DesktopPreferences = {
  /** Closing the window hides the app to the tray, so automatic backups keep running. */
  runInBackground: boolean
  /** The app starts, hidden in the tray, when the user signs in to Windows. */
  startWithWindows: boolean
}

/** The desktop updater's state (desktop/src/update-status.ts). */
export type DesktopUpdateState =
  | { kind: 'unsupported' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date' }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'installing'; version: string }
  | { kind: 'error'; message: string }

export type DesktopUpdateStatus = {
  currentVersion: string
  /** When the last check started (ISO), automatic or from the button. */
  lastCheckedAt: string | null
  lastCheckManual: boolean
  state: DesktopUpdateState
}

type DesktopBridge = {
  isDesktop: true
  platform: string
  preferences?: {
    get: () => Promise<DesktopPreferences | null>
    set: (patch: Partial<DesktopPreferences>) => Promise<DesktopPreferences | null>
  }
  pickFolder?: (current?: string | null) => Promise<string | null>
  /** App updates (portal → Settings). Absent in shells older than this feature. */
  updates?: {
    status: () => Promise<DesktopUpdateStatus | null>
    check: () => Promise<DesktopUpdateStatus | null>
    /**
     * False when there is nothing downloaded to install, or the user chose to go back and save
     * an unsaved form first. On true the app closes soon.
     */
    install: () => Promise<boolean>
  }
}

export function getDesktop(): DesktopBridge | null {
  return (window as Window & { desktop?: DesktopBridge }).desktop ?? null
}
