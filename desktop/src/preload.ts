/**
 * Preload — the only bridge between the web UI and Electron. Keep it tiny and explicit:
 * expose narrow, typed functions here (never `ipcRenderer` itself).
 */
import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,
})
