/**
 * App version numbers (semver `MAJOR.MINOR.PATCH[-PRERELEASE]`).
 *
 * Shared by the running app (downgrade guard) and the packaging script (next release version),
 * so it stays dependency-free and uses only erasable TypeScript: `scripts/package.mjs` imports
 * this file directly through Node's type stripping.
 *
 * Releases are plain `X.Y.Z`. Local test builds are `X.Y.Z-local.N`: semver ranks a pre-release
 * below its release, so a PC running a test build still updates to the real `X.Y.Z`.
 */

export type Version = {
  major: number
  minor: number
  patch: number
  /** Dot-separated pre-release identifiers, e.g. `['local', '3']`; empty for a release. */
  prerelease: string[]
}

export type Bump = 'patch' | 'minor' | 'major'

/** The version of the very first release, when GitHub has none yet. */
export const FIRST_VERSION = '0.1.0'

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

export function parseVersion(text: string): Version | null {
  const match = SEMVER.exec(text.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function mustParse(text: string): Version {
  const version = parseVersion(text)
  if (!version) throw new Error(`Not a valid version: "${text}"`)
  return version
}

function compareIdentifiers(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a)
  const bNumeric = /^\d+$/.test(b)
  if (aNumeric && bNumeric) return Math.sign(Number(a) - Number(b))
  if (aNumeric) return -1
  if (bNumeric) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** Semver order: negative if `a` is older than `b`, 0 if equal, positive if newer. */
export function compareVersions(a: string, b: string): number {
  const x = mustParse(a)
  const y = mustParse(b)
  const core = x.major - y.major || x.minor - y.minor || x.patch - y.patch
  if (core) return Math.sign(core)

  // A release ranks above any of its pre-releases (1.0.0-local.1 < 1.0.0).
  if (!x.prerelease.length || !y.prerelease.length) {
    return Math.sign(y.prerelease.length - x.prerelease.length)
  }
  for (let i = 0; i < Math.max(x.prerelease.length, y.prerelease.length); i++) {
    if (i >= x.prerelease.length) return -1
    if (i >= y.prerelease.length) return 1
    const order = compareIdentifiers(x.prerelease[i], y.prerelease[i])
    if (order) return order
  }
  return 0
}

export function isRelease(text: string): boolean {
  const version = parseVersion(text)
  return version !== null && version.prerelease.length === 0
}

/** Newest plain release among `tags` (`v1.2.3` or `1.2.3`); pre-releases and junk are ignored. */
export function latestRelease(tags: readonly string[]): string | null {
  let latest: string | null = null
  for (const tag of tags) {
    if (!isRelease(tag)) continue
    const version = tag.trim().replace(/^v/, '')
    if (!latest || compareVersions(version, latest) > 0) latest = version
  }
  return latest
}

/** The release after `latest` (or the first release when there is none). */
export function nextRelease(latest: string | null, bump: Bump = 'patch'): string {
  if (!latest) return FIRST_VERSION
  const { major, minor, patch } = mustParse(latest)
  if (bump === 'major') return `${major + 1}.0.0`
  if (bump === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

/**
 * Local test build: the next release with a `-local.N` counter, one above the highest
 * `-local.N` already built for that release (`existing` = versions found in the builds folder).
 */
export function nextLocalBuild(nextReleaseVersion: string, existing: readonly string[]): string {
  let highest = 0
  for (const text of existing) {
    const version = parseVersion(text)
    if (!version || compareVersions(versionCore(text), nextReleaseVersion) !== 0) continue
    const [label, counter] = version.prerelease
    if (label === 'local' && counter && /^\d+$/.test(counter)) {
      highest = Math.max(highest, Number(counter))
    }
  }
  return `${nextReleaseVersion}-local.${highest + 1}`
}

/** `1.2.3-local.4` → `1.2.3`. */
export function versionCore(text: string): string {
  const { major, minor, patch } = mustParse(text)
  return `${major}.${minor}.${patch}`
}
