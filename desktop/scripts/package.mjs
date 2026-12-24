/**
 * Package the desktop app (run after scripts/build.mjs) with a version derived from GitHub
 * Releases — the single source of truth for version numbers. package.json's `version` is only
 * the dev placeholder; the real one is injected at build time (config.extraMetadata.version).
 *
 *   node scripts/package.mjs release [--bump patch|minor|major]
 *     CI only (main). Next release after the newest one on GitHub (drafts included), built and
 *     uploaded as a DRAFT release: installed apps only see it once a human publishes it.
 *     Needs GH_TOKEN (or GITHUB_TOKEN) with write access to the repo.
 *
 *   node scripts/package.mjs local
 *     Manual test build: <next release>-local.<N>, copied to LOCAL_BUILDS_DIR
 *     (default: <home>/Desktop/Dentist/[2] Builds). Never uploads anything. Ranks below the
 *     real release, so a PC running a test build still auto-updates to it.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Plain TypeScript (erasable syntax only), loaded through Node's type stripping (Node ≥ 22.18).
import { latestRelease, nextLocalBuild, nextRelease } from '../src/version.ts'

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8'))
const productName = pkg.build.productName
const feed = pkg.build.publish.find((target) => target.provider === 'github')
const releaseDir = path.join(desktopDir, pkg.build.directories.output)
const BUMPS = ['patch', 'minor', 'major']

function fail(message) {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

function installerName(version) {
  return `${productName}-Setup-${version}.exe`
}

function githubToken() {
  const fromEnv = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  if (fromEnv) return fromEnv
  // Local machine: reuse the GitHub CLI login when there is one (it can also see drafts).
  const gh = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8', shell: true })
  return gh.status === 0 ? gh.stdout.trim() || null : null
}

const RELEASES_URL = `https://api.github.com/repos/${feed.owner}/${feed.repo}/releases`

/** A GitHub REST call on the repo's releases; fails the script with `what` on any error. */
async function githubReleases(token, what, { method = 'GET', query = '', body } = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `${productName}-packager`,
    'X-GitHub-Api-Version': '2022-11-28',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(`${RELEASES_URL}${query}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch (error) {
    fail(`Cannot reach GitHub to ${what} (${error.message}). Check the internet.`)
  }
  if (!response.ok) fail(`GitHub answered ${response.status} when trying to ${what}`)
  return response.json()
}

/** Tags of the repo's releases, drafts included when the token may see them. */
async function releaseTags(token) {
  const releases = await githubReleases(token, 'read the latest release', {
    query: '?per_page=100',
  })
  return releases.map((release) => release.tag_name)
}

/**
 * Creates the draft release `v<version>` before electron-builder uploads. electron-builder
 * uploads its files in parallel and, when no release with the tag exists yet, each upload may
 * create its own draft — the files end up split across duplicate drafts. With the draft already
 * there, every upload finds it by tag and lands in the same release.
 */
async function createDraftRelease(token, version) {
  const release = await githubReleases(token, `create the draft release v${version}`, {
    method: 'POST',
    body: {
      tag_name: `v${version}`,
      name: version,
      draft: true,
      // The commit CI built; GitHub creates the tag on it when the draft is published.
      ...(process.env.GITHUB_SHA ? { target_commitish: process.env.GITHUB_SHA } : {}),
    },
  })
  console.log(`▸ created draft release v${version} (${release.html_url})`)
  return release.id
}

/** A failed build must not leave an empty draft: it would count as a release and skip a version. */
async function deleteDraftRelease(token, id) {
  try {
    const response = await fetch(`${RELEASES_URL}/${id}`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': `${productName}-packager`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    })
    if (!response.ok) console.warn(`! Could not delete the empty draft (${response.status}).`)
  } catch (error) {
    console.warn(`! Could not delete the empty draft (${error.message}). Delete it on GitHub.`)
  }
}

async function electronBuilder(version, publish, onFailure = async () => {}) {
  fs.rmSync(releaseDir, { recursive: true, force: true })
  const args = [
    'electron-builder',
    '--win',
    '--publish',
    publish,
    `-c.extraMetadata.version=${version}`,
  ]
  console.log(`\n▸ electron-builder ${args.slice(1).join(' ')}`)
  const result = spawnSync('npx', args, { cwd: desktopDir, stdio: 'inherit', shell: true })
  if (result.status !== 0) {
    await onFailure()
    fail('electron-builder failed')
  }
  const installer = path.join(releaseDir, installerName(version))
  if (!fs.existsSync(installer)) fail(`Expected installer not found: ${installer}`)
  return installer
}

function writeCiOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

async function release(bump) {
  if (!BUMPS.includes(bump)) fail(`--bump must be one of ${BUMPS.join(', ')} (got "${bump}")`)
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  // Without a token drafts are invisible, and an unpublished draft's version would be reused.
  if (!token) fail('release needs GH_TOKEN (or GITHUB_TOKEN) to see draft releases and upload')
  process.env.GH_TOKEN = token

  const latest = latestRelease(await releaseTags(token))
  const version = nextRelease(latest, bump)
  console.log(`▸ latest release on GitHub: ${latest ?? 'none'} → building ${version} (${bump})`)
  writeCiOutput('version', version)

  const draftId = await createDraftRelease(token, version)
  await electronBuilder(version, 'always', () => deleteDraftRelease(token, draftId))
  console.log(`\n✔ ${version} uploaded as a DRAFT release. Test it, then publish it on GitHub.`)
}

async function local() {
  const outDir =
    process.env.LOCAL_BUILDS_DIR || path.join(os.homedir(), 'Desktop', 'Dentist', '[2] Builds')
  const token = githubToken()
  if (!token) {
    console.warn('! No GitHub login (gh auth login / GH_TOKEN): draft releases are not counted.')
  }

  const latest = latestRelease(await releaseTags(token))
  const prefix = `${productName}-Setup-`
  const built = fs.existsSync(outDir)
    ? fs
        .readdirSync(outDir)
        .filter((name) => name.startsWith(prefix) && name.endsWith('.exe'))
        .map((name) => name.slice(prefix.length, -'.exe'.length))
    : []
  const version = nextLocalBuild(nextRelease(latest), built)
  console.log(`▸ latest release on GitHub: ${latest ?? 'none'} → local test build ${version}`)

  // `--publish never` still bakes the GitHub feed into the app, so this build auto-updates.
  const installer = await electronBuilder(version, 'never')
  fs.mkdirSync(outDir, { recursive: true })
  const target = path.join(outDir, path.basename(installer))
  fs.copyFileSync(installer, target)
  console.log(`\n✔ ${target}`)
}

const [mode, ...rest] = process.argv.slice(2)
const bumpFlag = rest.indexOf('--bump')
const bump = bumpFlag >= 0 ? rest[bumpFlag + 1] : process.env.RELEASE_BUMP || 'patch'

if (mode === 'release') await release(bump)
else if (mode === 'local') await local()
else fail('usage: node scripts/package.mjs <release [--bump patch|minor|major] | local>')
