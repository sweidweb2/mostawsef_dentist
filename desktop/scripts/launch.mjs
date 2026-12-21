/**
 * Start Electron for local runs. Clears ELECTRON_RUN_AS_NODE, which shells spawned by VS Code
 * (and other Electron-based tools) may inherit — with it set, Electron runs as plain Node and
 * the app fails with "does not provide an export named 'app'".
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(String(electron), [desktopDir, ...process.argv.slice(2)], {
  env,
  stdio: 'inherit',
})
child.on('exit', (code) => process.exit(code ?? 0))
