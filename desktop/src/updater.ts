/**
 * Automatic updates from GitHub Releases (electron-updater; the release feed comes from
 * `build.publish` in package.json, baked into the installer as `app-update.yml`).
 *
 * - Checks shortly after startup and every few hours; offline → logged, retried next time.
 * - Downloads in the background, then asks "Restart now / Later". Never restarts on its own.
 * - "Later": installed silently the next time the app is closed (autoInstallOnAppQuit).
 * - Only published releases are seen (drafts are invisible) and never an older version.
 */
import { app, type BrowserWindow, dialog } from 'electron'
import electronUpdater from 'electron-updater'

const { autoUpdater } = electronUpdater

const FIRST_CHECK_DELAY_MS = 15_000
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

export type UpdaterOptions = {
  log: (message: string) => void
  /** The window the "update ready" question belongs to (null: ask later). */
  getWindow: () => BrowserWindow | null
  /** Stops the API and PostgreSQL cleanly before the installer replaces the program files. */
  beforeInstall: () => Promise<void>
}

export function startUpdater({ log, getWindow, beforeInstall }: UpdaterOptions): void {
  if (!app.isPackaged) {
    log('updates: disabled (not a packaged build)')
    return
  }

  autoUpdater.logger = {
    info: (message?: unknown) => log(`updates: ${String(message)}`),
    warn: (message?: unknown) => log(`updates: warning: ${String(message)}`),
    error: (message?: unknown) => log(`updates: error: ${String(message)}`),
    debug: () => {},
  }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false

  let asking = false
  let installing = false

  // Without a listener, an updater 'error' event would throw in the main process.
  autoUpdater.on('error', (error) => log(`updates: error: ${error.message}`))

  autoUpdater.on('update-downloaded', (info) => {
    const window = getWindow()
    if (asking || installing || !window || window.isDestroyed()) return
    asking = true
    void dialog
      .showMessageBox(window, {
        type: 'info',
        title: 'Update ready',
        message: `A new version (${info.version}) is ready to install.`,
        detail:
          'Restart now to install it (takes a few seconds), or choose Later: it will be ' +
          'installed the next time you close the app. Your data is kept.',
        buttons: ['Restart now', 'Later'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      .then(async ({ response }) => {
        if (response !== 0) {
          log(`updates: ${info.version} postponed until the app is closed`)
          return
        }
        installing = true
        log(`updates: installing ${info.version} now`)
        await beforeInstall()
        // Silent install of the downloaded update, then start the new version.
        autoUpdater.quitAndInstall(true, true)
      })
      .catch((error: Error) => log(`updates: install failed: ${error.message}`))
      .finally(() => {
        asking = false
      })
  })

  const check = () => {
    if (installing) return
    autoUpdater.checkForUpdates().catch((error: Error) => {
      // Offline, GitHub unreachable, rate-limited… the current version keeps working.
      log(`updates: check failed: ${error.message}`)
    })
  }
  setTimeout(check, FIRST_CHECK_DELAY_MS)
  setInterval(check, CHECK_INTERVAL_MS).unref()
}
