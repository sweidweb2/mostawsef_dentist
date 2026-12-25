/**
 * Automatic updates from GitHub Releases (electron-updater; the release feed comes from
 * `build.publish` in package.json, baked into the installer as `app-update.yml`).
 *
 * - Checks shortly after startup and every few hours; offline → logged, retried next time.
 * - Downloads in the background, then asks "Restart now / Later". Never restarts on its own.
 * - Asks only while the window is on screen (not hidden in the tray or minimised), and asks
 *   again a few hours after "Later": an app that keeps running in the tray rarely closes.
 * - "Restart now" with typing in a form that may not be saved → one more question first.
 * - "Later": also installed silently whenever the app really quits (autoInstallOnAppQuit).
 * - An update that didn't land (power cut, installer failure) is reported at the next start,
 *   with the releases page for a manual install; it is retried automatically.
 * - Only published releases are seen (drafts are invisible) and never an older version.
 * - Manual control (portal → Settings → App updates, via preload): `checkNow` runs a check at
 *   once and downloads what it finds without the dialog (the page offers "Install"), and
 *   `installNow` installs a downloaded update right away — the same clean stop as "Restart now".
 */
import path from 'node:path'
import { app, type BrowserWindow, dialog, shell } from 'electron'
import electronUpdater from 'electron-updater'

import { settlePendingUpdate, writePendingUpdate } from './update-guard.js'
import { type UpdateStatus, UpdateStatusTracker } from './update-status.js'

const { autoUpdater } = electronUpdater

/** Manual download (same repo as `build.publish` in package.json). */
const RELEASES_PAGE = 'https://github.com/sweidweb2/mostawsef_dentist/releases/latest'

const FIRST_CHECK_DELAY_MS = 15_000
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
/** After "Later", ask again no sooner than this. */
const REASK_AFTER_MS = 4 * 60 * 60 * 1000

/** Set by the shared web `Form` component once the user types in it. */
const UNSAVED_FORM_CHECK = `document.querySelector('form[data-dirty]') !== null`

/** Version downloaded and waiting to be installed when the app quits (null: none). */
let waitingVersion: string | null = null

/** An update will install when the app quits: the closing backup must run even if nothing changed. */
export function updateWaiting(): string | null {
  return waitingVersion
}

export type UpdaterOptions = {
  log: (message: string) => void
  /** The window the "update ready" question belongs to (null: ask later). */
  getWindow: () => BrowserWindow | null
  /** Stops the API and PostgreSQL cleanly before the installer replaces the program files. */
  beforeInstall: () => Promise<void>
}

/** What the portal's Settings page can do (see preload.ts → `window.desktop.updates`). */
export type UpdaterControls = {
  status: () => UpdateStatus
  /** Check now (download starts on its own when there is a newer version). */
  checkNow: () => Promise<UpdateStatus>
  /** Install the downloaded update now: the app closes, installs and starts again. */
  installNow: () => Promise<boolean>
}

export function startUpdater({ log, getWindow, beforeInstall }: UpdaterOptions): UpdaterControls {
  const tracker = new UpdateStatusTracker(app.getVersion(), app.isPackaged)
  if (!app.isPackaged) {
    log('updates: disabled (not a packaged build)')
    return {
      status: () => tracker.snapshot(),
      checkNow: () => Promise.resolve(tracker.snapshot()),
      installNow: () => Promise.resolve(false),
    }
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

  /** Version downloaded and waiting to be installed. */
  let ready: string | null = null
  let lastAskedAt = 0
  let asking = false
  let installing = false
  /** The current check came from the button. */
  let manualCheck = false
  /**
   * The waiting download was found (or asked for again) by the button: it is offered on the
   * Settings page, not by a dialog. Set when the update is found, so an automatic check running
   * during the download doesn't turn it back into a dialog (and the other way round).
   */
  let offeredOnPage = false

  // Did the update tried last time land? (Power cut, installer failure… → still old version.)
  const pendingFile = path.join(app.getPath('userData'), 'pending-update.json')
  const markPending = (to: string) => writePendingUpdate(pendingFile, app.getVersion(), to)
  const previous = settlePendingUpdate(pendingFile, app.getVersion())
  let unfinished: string | null = null
  if (previous.status === 'installed') log(`updates: ${previous.from} → ${previous.to} installed`)
  if (previous.status === 'failed') {
    log(`updates: install of ${previous.to} did not finish, still on ${app.getVersion()}`)
    unfinished = previous.to
  }

  function tellUnfinished(window: BrowserWindow): void {
    const version = unfinished
    if (!version) return
    unfinished = null
    asking = true
    void dialog
      .showMessageBox(window, {
        type: 'warning',
        title: 'Update did not finish',
        message: `The update to version ${version} did not finish.`,
        detail:
          `You are still on version ${app.getVersion()} and your data is safe. The update will ` +
          'be tried again automatically. If this keeps happening, download the installer from ' +
          'the releases page and run it (your data is kept).',
        buttons: ['OK', 'Open the releases page'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      })
      .then(({ response }) => {
        if (response === 1) void shell.openExternal(RELEASES_PAGE)
      })
      .catch((error: Error) => log(`updates: notice failed: ${error.message}`))
      .finally(() => {
        asking = false
        maybeAsk() // the retry, if the update is already downloaded again
      })
  }

  async function hasUnsavedForm(window: BrowserWindow): Promise<boolean> {
    try {
      return (await window.webContents.executeJavaScript(UNSAVED_FORM_CHECK)) === true
    } catch {
      return false // page not loaded (error page…): nothing typed there
    }
  }

  /** True when there is nothing unsaved, or the user chose to restart anyway. */
  async function confirmUnsaved(window: BrowserWindow): Promise<boolean> {
    if (!(await hasUnsavedForm(window))) return true
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      title: 'Unsaved changes',
      message: 'A form on the screen has changes that may not be saved yet.',
      detail:
        'Go back, save your work, then restart. The update will be offered again later, ' +
        'or installed when you close the app.',
      buttons: ['Go back', 'Restart anyway'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    return response === 1
  }

  async function ask(window: BrowserWindow, version: string): Promise<void> {
    const { response } = await dialog.showMessageBox(window, {
      type: 'info',
      title: 'Update ready',
      message: `A new version (${version}) is ready to install.`,
      detail:
        'Restart now to install it (takes a few seconds), or choose Later: you will be ' +
        'reminded again, and it is installed whenever the app is fully closed. Your data is kept.',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
    if (response !== 0 || !(await confirmUnsaved(window))) {
      log(`updates: ${version} postponed`)
      return
    }
    await install(version)
  }

  /** Stops the API and PostgreSQL cleanly, then runs the installer silently and restarts. */
  async function install(version: string): Promise<void> {
    installing = true
    tracker.installing(version)
    log(`updates: installing ${version} now`)
    try {
      await beforeInstall()
    } catch (error) {
      // Half stopped: quitting still installs the update on the way out (autoInstallOnAppQuit).
      log(`updates: clean stop before install failed: ${(error as Error).message}`)
      app.quit()
      return
    }
    // Silent install of the downloaded update, then start the new version.
    markPending(version)
    autoUpdater.quitAndInstall(true, true)
  }

  function maybeAsk(): void {
    if (asking || installing) return
    const window = getWindow()
    // Hidden in the tray or minimised: nobody would see the question. Ask once it's back.
    if (!window || window.isDestroyed() || !window.isVisible() || window.isMinimized()) return
    if (unfinished) {
      tellUnfinished(window) // one dialog at a time: the update question follows it
      return
    }
    if (!ready || Date.now() - lastAskedAt < REASK_AFTER_MS) return

    asking = true
    lastAskedAt = Date.now()
    ask(window, ready)
      .catch((error: Error) => log(`updates: install failed: ${error.message}`))
      .finally(() => {
        asking = false
      })
  }

  // Without a listener, an updater 'error' event would throw in the main process.
  autoUpdater.on('error', (error) => {
    log(`updates: error: ${error.message}`)
    tracker.failed(error.message)
  })
  autoUpdater.on('checking-for-update', () => tracker.checking(manualCheck, new Date()))
  autoUpdater.on('update-available', (info) => {
    offeredOnPage = offeredOnPage || manualCheck
    tracker.available(info.version)
  })
  autoUpdater.on('update-not-available', () => tracker.notAvailable())
  autoUpdater.on('download-progress', (progress) => tracker.progress(progress.percent))

  autoUpdater.on('update-downloaded', (info) => {
    ready = info.version
    waitingVersion = info.version
    tracker.downloaded(info.version)
    // Found by the button: the Settings page offers "Install" (the dialog comes back after
    // the usual 4 h if it isn't used). Found automatically: offered right away.
    lastAskedAt = offeredOnPage ? Date.now() : 0
    maybeAsk()
  })

  // The window coming back from the tray (or any focus) is a moment someone can answer.
  app.on('browser-window-focus', maybeAsk)

  // "Later" path: electron-updater installs on the way out of a normal quit (exit code 0).
  app.on('quit', (_event, exitCode) => {
    if (ready && !installing && exitCode === 0) markPending(ready)
  })

  /** Resolves once the check is answered (a download it starts carries on in the background). */
  async function runCheck(manual: boolean): Promise<void> {
    manualCheck = manual
    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      // Offline, GitHub unreachable, rate-limited… the current version keeps working.
      log(`updates: check failed: ${(error as Error).message}`)
      tracker.failed((error as Error).message)
    }
  }

  const check = () => {
    if (installing) return
    maybeAsk()
    void runCheck(false)
  }
  setTimeout(check, FIRST_CHECK_DELAY_MS)
  setInterval(check, CHECK_INTERVAL_MS).unref()

  return {
    status: () => tracker.snapshot(),
    checkNow: async () => {
      // Already downloaded (or installing): nothing new to look for — the page offers Install.
      if (!installing && !ready) {
        log('updates: manual check')
        await runCheck(true)
      }
      return tracker.snapshot()
    },
    installNow: async () => {
      if (installing || asking || !ready) return false
      const window = getWindow()
      // The same question as "Restart now": typed changes on the screen would be lost.
      if (window && !window.isDestroyed()) {
        asking = true
        try {
          if (!(await confirmUnsaved(window))) {
            log(`updates: ${ready} install from Settings postponed (unsaved form)`)
            return false
          }
        } finally {
          asking = false
        }
      }
      if (installing || !ready) return false
      log(`updates: install of ${ready} requested from Settings`)
      // Not awaited: the app quits during it, so the page would never get an answer.
      install(ready).catch((error: Error) => log(`updates: install failed: ${error.message}`))
      return true
    },
  }
}
