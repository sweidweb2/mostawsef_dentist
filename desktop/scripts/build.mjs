/**
 * Assemble everything the desktop app needs:
 *
 *   dist/main.js, dist/preload.cjs   Electron main + preload (bundled, go inside app.asar)
 *   build/api/server.mjs             backend bundled into one file (Prisma client included)
 *   build/web/                       frontend built with `--mode desktop` (same-origin /api/v1)
 *   build/migrations/                backend/prisma/migrations
 *   build/postgres/                  PostgreSQL binaries for this platform
 *   build/icon.ico                   app icon for the tray (the window icon comes from the exe)
 *
 * `build/` is shipped as `<resources>/runtime` by electron-builder (outside asar, so the
 * Postgres executables can run).
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import esbuild from 'esbuild'

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoDir = path.resolve(desktopDir, '..')
const backendDir = path.join(repoDir, 'backend')
const frontendDir = path.join(repoDir, 'frontend')
const distDir = path.join(desktopDir, 'dist')
const buildDir = path.join(desktopDir, 'build')

// Lets bundled CommonJS deps (pg, express, …) call `require` inside an ESM bundle.
const requireShim =
  "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"

function step(title) {
  console.log(`\n▸ ${title}`)
}

function npm(args, cwd) {
  const result = spawnSync('npm', args, { cwd, stdio: 'inherit', shell: true })
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed in ${cwd}`)
}

function postgresPackageDir() {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform]
  const dir = path.join(desktopDir, 'node_modules', '@embedded-postgres', `${os}-${process.arch}`)
  if (!fs.existsSync(dir)) {
    throw new Error(
      `PostgreSQL binaries not installed for ${process.platform}-${process.arch}: ${dir}`,
    )
  }
  return path.join(dir, 'native')
}

fs.rmSync(distDir, { recursive: true, force: true })
fs.rmSync(buildDir, { recursive: true, force: true })
fs.mkdirSync(buildDir, { recursive: true })

step('Electron main + preload')
await esbuild.build({
  entryPoints: [path.join(desktopDir, 'src', 'main.ts')],
  outfile: path.join(distDir, 'main.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron', 'pg-native'],
  banner: { js: requireShim },
  logLevel: 'warning',
})
await esbuild.build({
  entryPoints: [path.join(desktopDir, 'src', 'preload.ts')],
  outfile: path.join(distDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'warning',
})

step('Backend → build/api/server.mjs')
npm(['run', 'prisma:generate'], backendDir)
await esbuild.build({
  entryPoints: [path.join(backendDir, 'src', 'server.ts')],
  outfile: path.join(buildDir, 'api', 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['pg-native'],
  banner: { js: requireShim },
  logLevel: 'warning',
})

step('Frontend → build/web')
npm(
  [
    'run',
    'build',
    '--',
    '--mode',
    'desktop',
    '--outDir',
    path.join(buildDir, 'web'),
    '--emptyOutDir',
  ],
  frontendDir,
)

step('Migrations → build/migrations')
fs.cpSync(path.join(backendDir, 'prisma', 'migrations'), path.join(buildDir, 'migrations'), {
  recursive: true,
  filter: (src) => !src.endsWith('.toml'),
})

step('PostgreSQL binaries → build/postgres')
fs.cpSync(postgresPackageDir(), path.join(buildDir, 'postgres'), {
  recursive: true,
  // Skip pgAdmin GUI libraries bundled with the Windows distribution (not needed by the server).
  filter: (src) => !/[\\/](wx\w+\.dll|testplug\.dll|pg-symlinks\.json)$/i.test(src),
})

step('App icon → build/icon.ico (tray)')
fs.copyFileSync(path.join(desktopDir, 'installer', 'icon.ico'), path.join(buildDir, 'icon.ico'))

console.log('\n✔ desktop build ready')
