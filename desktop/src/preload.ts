/**
 * Preload — the only bridge between the web UI and Electron. Keep it tiny and explicit:
 * expose narrow, typed functions here (never `ipcRenderer` itself). The main process answers
 * these only for the app's own window and validates every value it receives.
 */
import { contextBridge, ipcRenderer } from 'electron'

type Preferences = { runInBackground: boolean; startWithWindows: boolean }

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,
  /** Run in the tray / start with Windows (Settings → Backups). */
  preferences: {
    get: (): Promise<Preferences | null> => ipcRenderer.invoke('desktop:get-preferences'),
    set: (patch: Partial<Preferences>): Promise<Preferences | null> =>
      ipcRenderer.invoke('desktop:set-preferences', patch),
  },
  /** Windows' folder picker; resolves to the chosen absolute path, or null when cancelled. */
  pickFolder: (current?: string | null): Promise<string | null> =>
    ipcRenderer.invoke('desktop:pick-folder', current ?? null),
})
