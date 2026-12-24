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

type DesktopBridge = {
  isDesktop: true
  platform: string
  preferences?: {
    get: () => Promise<DesktopPreferences | null>
    set: (patch: Partial<DesktopPreferences>) => Promise<DesktopPreferences | null>
  }
  pickFolder?: (current?: string | null) => Promise<string | null>
}

export function getDesktop(): DesktopBridge | null {
  return (window as Window & { desktop?: DesktopBridge }).desktop ?? null
}
