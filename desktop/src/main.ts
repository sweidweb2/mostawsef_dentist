/**
 * Desktop entry (Electron main process).
 *
 * Startup:  downgrade guard → local PostgreSQL (initdb on first run; safety copy of the data on
 *           the first start of a new version) → migrations → API (utility process, also serves
 *           the built frontend) → main window on http://127.0.0.1:<port>/ → update checks
 * Shutdown: backup when data changed (asked from the API) → API process → `pg_ctl stop -m fast` → exit
 * Background: with "run in background" on, closing the window hides the app to the tray; with
 *           "start with Windows" on, it starts hidden in the tray at sign-in (`--background`).
 *
 * Runtime files (api bundle, web build, migrations, postgres binaries) live in `build/` during
 * development and in `<resources>/runtime` once packaged. User data (database, secrets, logs,
 * update safety copies) lives in Electron's userData folder, e.g. %APPDATA%\mostawsef-dentist.
 */
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  Menu,
  nativeImage,
  safeStorage,
  session,
  shell,
  Tray,
  type UtilityProcess,
  utilityProcess,
} from 'electron'

import { type ErrorPageOptions, errorPageUrl } from './error-page.js'
import { requestExitBackup } from './exit-backup.js'
import { rotateLog } from './logs.js'
import { applyMigrations } from './migrate.js'
import { isExternalWebUrl, isSameOrigin } from './navigation.js'
import { pickPort } from './ports.js'
import { LocalPostgres } from './postgres.js'
import {
  parsePreferencesPatch,
  type Preferences,
  readPreferences,
  writePreferences,
} from './preferences.js'
import { loadOrCreateSettings, type SettingsCipher } from './settings.js'
import {
  assertNotDowngrade,
  readLastRunVersion,
  takeSnapshot,
  writeLastRunVersion,
} from './update-guard.js'
import { startUpdater, type UpdaterControls, updateWaiting } from './updater.js'

const PREFERRED_API_PORT = 47_831
const PREFERRED_DB_PORT = 54_329
const DB_NAME = 'my_app'
const DB_USER = 'postgres'
/** Least-privilege role the API connects as (the superuser only runs migrations). */
const DB_APP_ROLE = 'app_user'
/** Must match backend `LOCAL_ACCESS_COOKIE` (middleware/local-access.ts). */
const ACCESS_COOKIE = 'app_access'

/** settings.json encrypted with DPAPI (this Windows account only), when the OS offers it. */
function settingsCipher(): SettingsCipher | undefined {
  if (!safeStorage.isEncryptionAvailable()) return undefined
  return {
    encrypt: (plain) => safeStorage.encryptString(plain),
    decrypt: (data) => safeStorage.decryptString(data),
  }
}

const here = path.dirname(fileURLToPath(import.meta.url))
const runtimeDir = app.isPackaged
  ? path.join(process.resourcesPath, 'runtime')
  : path.join(here, '..', 'build')

// Dev runs (`npm run desktop:dev`) get their own database so they never touch an installed copy.
if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), `${app.getName()} (dev)`))
}
const userData = app.getPath('userData')
const logsDir = path.join(userData, 'logs')
const mainLogFile = path.join(logsDir, 'main.log')

let postgres: LocalPostgres | null = null
let api: UtilityProcess | null = null
let mainWindow: BrowserWindow | null = null
/** Set once the API is up (portal → Settings → App updates). */
let updater: UpdaterControls | null = null
let splash: BrowserWindow | null = null
let quitting = false
let tray: Tray | null = null
/** Set once the API is up: where it listens and the per-launch secrets to talk to it. */
let apiAccess: { origin: string; accessToken: string; internalToken: string } | null = null
const preferencesFile = path.join(userData, 'preferences.json')
let preferences: Preferences = readPreferences(preferencesFile)
/** Started at Windows sign-in: stay in the tray instead of opening the window. */
const startedInBackground = process.argv.includes('--background')

function log(message: string) {
  const line = `${new Date().toISOString()} ${message}\n`
  fs.appendFileSync(mainLogFile, line)
  if (!app.isPackaged) process.stdout.write(line)
}

function showSplash() {
  splash = new BrowserWindow({
    width: 360,
    height: 200,
    frame: false,
    resizable: false,
    show: true,
    webPreferences: { sandbox: true, contextIsolation: true },
  })
  const html = `<html><body style="margin:0;display:grid;place-items:center;height:100vh;
    font-family:system-ui,sans-serif;background:#fff;color:#222">
    <div style="text-align:center"><div style="font-size:18px;font-weight:600">${app.getName()}</div>
    <div style="margin-top:8px;font-size:13px;color:#666">Starting…</div></div></body></html>`
  void splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

function startApi(env: Record<string, string>): Promise<UtilityProcess> {
  const logFile = fs.createWriteStream(path.join(logsDir, 'api.log'), { flags: 'a' })
  const child = utilityProcess.fork(path.join(runtimeDir, 'api', 'server.mjs'), [], {
    // Inherit the OS environment: on Windows, a process without SystemRoot & co. cannot
    // initialise Winsock and its server never accepts connections.
    env: { ...process.env, ...env },
    cwd: path.join(runtimeDir, 'api'),
    stdio: 'pipe',
    serviceName: 'api',
  })
  child.stdout?.pipe(logFile)
  child.stderr?.pipe(logFile)

  return new Promise((resolve, reject) => {
    const healthUrl = `http://127.0.0.1:${env.PORT}/api/v1/health`
    const deadline = Date.now() + 30_000
    let exited = false

    child.once('exit', (code) => {
      exited = true
      if (!quitting) {
        log(`api exited with code ${code}`)
        reject(new Error(`API process exited with code ${code}`))
      }
    })

    const poll = async () => {
      if (exited) return
      try {
        const response = await fetch(healthUrl)
        if (response.ok) {
          resolve(child)
          return
        }
      } catch {
        // not listening yet
      }
      if (Date.now() > deadline) {
        child.kill()
        reject(new Error('API did not become healthy within 30s'))
        return
      }
      setTimeout(() => void poll(), 250)
    }
    void poll()
  })
}

/** Replace the window's content with the static error page (and make sure it is visible). */
function showErrorPage(
  window: BrowserWindow,
  options: Omit<ErrorPageOptions, 'appName' | 'logsDir'>,
) {
  if (window.isDestroyed()) return
  splash?.destroy()
  splash = null
  void window.loadURL(errorPageUrl({ appName: app.getName(), logsDir, ...options }))
  if (!window.isVisible()) window.show()
}

function createMainWindow(origin: string) {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: app.getName(),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  // Only our own origin may load in the app window; everything else opens in the browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalWebUrl(url) && !isSameOrigin(url, origin)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (!isSameOrigin(url, origin)) {
      event.preventDefault()
      if (isExternalWebUrl(url)) void shell.openExternal(url)
    }
  })

  // The UI could not be loaded (API unreachable, bad response…). ERR_ABORTED (-3) is a
  // navigation superseded by another one, not a failure; data: URLs are our own error page.
  window.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3 || validatedURL.startsWith('data:')) return
      log(`main window failed to load ${validatedURL}: ${errorCode} ${errorDescription}`)
      showErrorPage(window, {
        title: 'The app could not be displayed',
        message: 'The app screen failed to load. Try again; if it still fails, restart the app.',
        detail: `${errorDescription} (${errorCode})`,
        retryUrl: `${origin}/`,
      })
    },
  )

  // The renderer crashed or was killed (out of memory, GPU failure…).
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return
    log(`renderer gone: ${details.reason} (exit code ${details.exitCode})`)
    showErrorPage(window, {
      title: 'The app stopped unexpectedly',
      message: 'The app screen crashed. Your saved data is safe. Try again to reopen it.',
      detail: `${details.reason}, exit code ${details.exitCode}`,
      retryUrl: `${origin}/`,
    })
  })

  window.once('ready-to-show', () => {
    splash?.destroy()
    splash = null
    if (startedInBackground && preferences.runInBackground) return
    window.show()
  })
  // Running in the background: the close button hides the window; the tray's Quit really quits.
  window.on('close', (event) => {
    if (quitting || !preferences.runInBackground) return
    event.preventDefault()
    window.hide()
    notifyStillRunning()
  })
  // Windows is shutting down, restarting or signing out with the app open: ask it to wait
  // ("…is preventing shutdown") while the closing backup finishes, then quit; Windows goes on.
  window.on('query-session-end', (event) => {
    if (quitting) return
    log('windows session ending: backing up before quitting')
    event.preventDefault()
    app.quit()
  })
  window.on('closed', () => {
    mainWindow = null
  })

  void window.loadURL(`${origin}/`)
  return window
}

function showMainWindow() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

let toldStillRunning = false
/** Once per launch, so a hidden window isn't mistaken for a closed app. */
function notifyStillRunning() {
  if (toldStillRunning || !tray) return
  toldStillRunning = true
  tray.displayBalloon({
    title: app.getName(),
    content: 'Still running here, so automatic backups keep working. Right-click → Quit to close.',
  })
}

/** The tray icon exists only while "run in background" is on. */
function syncTray() {
  if (!preferences.runInBackground) {
    tray?.destroy()
    tray = null
    return
  }
  if (tray) return
  tray = new Tray(nativeImage.createFromPath(path.join(runtimeDir, 'icon.ico')))
  tray.setToolTip(app.getName())
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Open ${app.getName()}`, click: showMainWindow },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  )
  tray.on('double-click', showMainWindow)
}

/** Windows starts the app at sign-in, hidden in the tray (installed app only). */
function syncLoginItem() {
  if (!app.isPackaged) return
  app.setLoginItemSettings({
    openAtLogin: preferences.startWithWindows,
    args: ['--background'],
  })
}

/** IPC is answered only for our own window (the page loaded from the local API). */
function fromAppWindow(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url
  return Boolean(apiAccess && url && isSameOrigin(url, apiAccess.origin))
}

/** The few desktop-only features of the Settings page (see preload.ts). */
function registerIpc() {
  ipcMain.handle('desktop:get-preferences', (event) => (fromAppWindow(event) ? preferences : null))
  ipcMain.handle('desktop:set-preferences', (event, input: unknown) => {
    const patch = parsePreferencesPatch(input)
    if (!fromAppWindow(event) || !patch) return null
    preferences = writePreferences(preferencesFile, preferences, patch)
    log(`preferences: ${JSON.stringify(preferences)}`)
    syncTray()
    syncLoginItem()
    return preferences
  })
  ipcMain.handle('desktop:pick-folder', async (event, current: unknown) => {
    if (!fromAppWindow(event) || !mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a folder for backups',
      buttonLabel: 'Use this folder',
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
      defaultPath:
        typeof current === 'string' && path.isAbsolute(current)
          ? current
          : app.getPath('documents'),
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  // App updates (portal Settings). Takes no input; null before the updater has started.
  ipcMain.handle('desktop:update-status', (event) =>
    fromAppWindow(event) ? (updater?.status() ?? null) : null,
  )
  ipcMain.handle('desktop:update-check', async (event) =>
    fromAppWindow(event) && updater ? updater.checkNow() : null,
  )
  ipcMain.handle('desktop:update-install', async (event) =>
    fromAppWindow(event) && updater ? updater.installNow() : false,
  )
}

let savingWindow: BrowserWindow | null = null
function showSavingWindow() {
  savingWindow = new BrowserWindow({
    width: 360,
    height: 160,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    show: true,
    webPreferences: { sandbox: true, contextIsolation: true },
  })
  const html = `<html><body style="margin:0;display:grid;place-items:center;height:100vh;
    font-family:system-ui,sans-serif;background:#fff;color:#222">
    <div style="text-align:center"><div style="font-size:16px;font-weight:600">Saving a backup…</div>
    <div style="margin-top:8px;font-size:13px;color:#666">The app closes when it is done.</div></div></body></html>`
  void savingWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

/**
 * Before stopping the API: ask it for an ON_CLOSE backup. It only runs when clinic data changed
 * since the last backup, so usually this takes a moment or nothing at all. Never throws.
 */
async function backupBeforeExit(force = updateWaiting() !== null) {
  if (!apiAccess || !api) return
  mainWindow?.hide()
  showSavingWindow()
  try {
    const outcome = await requestExitBackup({ ...apiAccess, force })
    log(`backup on close${force ? ' (update waiting)' : ''}: ${outcome}`)
  } finally {
    savingWindow?.destroy()
    savingWindow = null
  }
}

async function boot() {
  fs.mkdirSync(logsDir, { recursive: true })
  for (const name of ['main.log', 'api.log', 'postgres.log', 'postgres-ctl.log']) {
    rotateLog(path.join(logsDir, name))
  }
  log(`starting ${app.getName()} ${app.getVersion()} (packaged=${app.isPackaged})`)

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  )
  // Every download (e.g. a backup) opens the Windows "Save As" window, so the user picks the
  // folder — a USB drive, a synced folder… No save path is set: the dialog always asks.
  session.defaultSession.on('will-download', (_event, item) => {
    const fileName = item.getFilename()
    item.setSaveDialogOptions({
      title: 'Save backup',
      defaultPath: path.join(app.getPath('documents'), fileName),
      buttonLabel: 'Save',
    })
    item.once('done', (_e, state) => log(`download ${fileName}: ${state}`))
  })
  if (app.isPackaged) Menu.setApplicationMenu(null)

  if (!(startedInBackground && preferences.runInBackground)) showSplash()
  registerIpc()
  syncTray()
  syncLoginItem()

  // No downgrades: an older app must not open data a newer version may have migrated.
  const appVersion = app.getVersion()
  const runStateFile = path.join(userData, 'last-run.json')
  const lastRunVersion = readLastRunVersion(runStateFile)
  assertNotDowngrade(lastRunVersion, appVersion)

  const settings = loadOrCreateSettings(path.join(userData, 'settings.json'), settingsCipher())
  const [dbPort, apiPort] = await Promise.all([
    pickPort(PREFERRED_DB_PORT),
    pickPort(PREFERRED_API_PORT),
  ])

  const dataDir = path.join(userData, 'database')
  postgres = new LocalPostgres({
    binDir: path.join(runtimeDir, 'postgres'),
    dataDir,
    logFile: path.join(logsDir, 'postgres.log'),
    port: dbPort,
    user: DB_USER,
    password: settings.dbPassword,
    database: DB_NAME,
  })

  // First start of a new version on existing data: copy the data before anything changes it.
  let safetyCopy: string | null = null
  if (!postgres.isInitialised()) {
    log('initialising database cluster (first run)')
    await postgres.initialise()
  } else if (lastRunVersion !== appVersion) {
    await postgres.stopIfRunning()
    log(`safety copy of the data before updating ${lastRunVersion ?? 'unknown'} → ${appVersion}`)
    safetyCopy = takeSnapshot({
      dataDir,
      snapshotsDir: path.join(userData, 'update-snapshots'),
      from: lastRunVersion,
      to: appVersion,
    })
    log(`safety copy ready: ${safetyCopy}`)
  }
  log(`starting postgres on 127.0.0.1:${dbPort}`)
  await postgres.start()
  await postgres.ensureDatabase()
  try {
    await applyMigrations(postgres.connectionString, path.join(runtimeDir, 'migrations'), log)
  } catch (error) {
    if (!safetyCopy) throw error
    throw new Error(
      `${(error as Error).message}\n\nA copy of your data from before this update is in:\n${safetyCopy}`,
      { cause: error },
    )
  }
  await postgres.ensureAppRole(DB_APP_ROLE, settings.appDbPassword)
  writeLastRunVersion(runStateFile, appVersion)

  const origin = `http://127.0.0.1:${apiPort}`
  // Per-launch secret: only our window's session carries it, so other local processes
  // can't use the API (the clinic routes have no sign-in). Never written to disk or logged.
  const accessToken = randomBytes(32).toString('hex')
  // Per-launch secret for main → API calls only (the automatic backup on close); the web page
  // never sees it. Never written to disk or logged.
  const internalToken = randomBytes(32).toString('hex')
  log(`starting api on ${origin}`)
  api = await startApi({
    NODE_ENV: 'production',
    APP_NAME: 'my-app-desktop-api',
    HOST: '127.0.0.1',
    PORT: String(apiPort),
    DATABASE_URL: postgres.connectionStringAs(DB_APP_ROLE, settings.appDbPassword),
    JWT_ACCESS_SECRET: settings.jwtAccessSecret,
    JWT_REFRESH_SECRET: settings.jwtRefreshSecret,
    CORS_ORIGINS: origin,
    // DNS-rebinding guard: only requests addressed to our own loopback origin are served.
    ALLOWED_HOSTS: `127.0.0.1:${apiPort},localhost:${apiPort}`,
    STATIC_DIR: path.join(runtimeDir, 'web'),
    BACKUP_DIR: path.join(userData, 'backups'),
    LOG_LEVEL: 'info',
    // Single local user — keep the brute-force limit on /auth, relax the general one.
    RATE_LIMIT_MAX: '100000',
    LOCAL_ACCESS_TOKEN: accessToken,
    INTERNAL_TOKEN: internalToken,
  })
  apiAccess = { origin, accessToken, internalToken }

  await session.defaultSession.cookies.set({
    url: origin,
    name: ACCESS_COOKIE,
    value: accessToken,
    httpOnly: true,
    sameSite: 'strict',
  })
  mainWindow = createMainWindow(origin)

  updater = startUpdater({
    log,
    getWindow: () => mainWindow,
    beforeInstall: async () => {
      quitting = true
      await backupBeforeExit(true)
      await shutdown()
    },
  })

  // The local API died after startup: every screen would fail, so say so instead. Restarting
  // the app restarts the API (and keeps the single-instance + clean Postgres shutdown rules).
  api.once('exit', (code) => {
    if (quitting || !mainWindow) return
    showErrorPage(mainWindow, {
      title: 'The app’s local service stopped',
      message: 'The app can no longer reach its data. Close the app and open it again.',
      detail: `API process exited with code ${code}`,
    })
  })
}

async function shutdown() {
  if (api) {
    log('stopping api')
    api.kill()
    api = null
  }
  if (postgres) {
    log('stopping postgres')
    try {
      await postgres.stop()
    } catch (error) {
      log(`postgres stop failed: ${(error as Error).message}`)
    }
    postgres = null
  }
}

// One instance only — two copies must never run against the same database folder.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Opening the app again (shortcut, or while it hides in the tray) shows the running one.
  app.on('second-instance', showMainWindow)

  app.on('before-quit', (event) => {
    if (quitting) return
    quitting = true
    event.preventDefault()
    void backupBeforeExit()
      .then(shutdown)
      .finally(() => app.exit(0))
  })

  app.on('window-all-closed', () => app.quit())

  app
    .whenReady()
    .then(boot)
    .catch(async (error: Error) => {
      log(`startup failed: ${error.stack ?? error.message}`)
      splash?.destroy()
      dialog.showErrorBox(
        `${app.getName()} could not start`,
        `${error.message}\n\nLogs: ${logsDir}`,
      )
      quitting = true
      await shutdown()
      app.exit(1)
    })
}
