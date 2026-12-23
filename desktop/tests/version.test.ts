import { describe, expect, it } from 'vitest'

import {
  compareVersions,
  latestRelease,
  nextLocalBuild,
  nextRelease,
  parseVersion,
  versionCore,
} from '../src/version.js'

describe('parseVersion', () => {
  it('reads releases, tags and pre-releases', () => {
    expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] })
    expect(parseVersion('v0.1.0')).toEqual({ major: 0, minor: 1, patch: 0, prerelease: [] })
    expect(parseVersion('1.0.2-local.3')?.prerelease).toEqual(['local', '3'])
  })

  it('rejects anything else', () => {
    for (const text of ['', '1.2', 'latest', '1.2.3.4', 'v1.x.0']) {
      expect(parseVersion(text)).toBeNull()
    }
  })
})

describe('compareVersions', () => {
  it.each([
    ['0.1.0', '0.1.1', -1],
    ['0.2.0', '0.1.9', 1],
    ['1.0.0', '0.99.99', 1],
    ['0.1.10', '0.1.9', 1],
    ['1.0.0', '1.0.0', 0],
    // A test build ranks below its release, above the previous release.
    ['1.0.2-local.3', '1.0.2', -1],
    ['1.0.2-local.3', '1.0.1', 1],
    ['1.0.2-local.10', '1.0.2-local.9', 1],
    ['0.0.0-dev', '0.1.0', -1],
  ])('%s vs %s → %i', (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected)
    expect(compareVersions(b, a)).toBe(-expected || 0)
  })

  it('throws on an invalid version', () => {
    expect(() => compareVersions('one', '1.0.0')).toThrow(/Not a valid version/)
  })
})

describe('latestRelease', () => {
  it('picks the highest plain release, ignoring pre-releases and junk tags', () => {
    expect(latestRelease(['v0.1.0', 'v0.1.10', 'v0.1.9', 'v0.2.0-beta.1', 'nightly'])).toBe(
      '0.1.10',
    )
  })

  it('is null when there is no release yet', () => {
    expect(latestRelease([])).toBeNull()
    expect(latestRelease(['v1.0.0-local.1'])).toBeNull()
  })
})

describe('nextRelease', () => {
  it('starts at 0.1.0', () => {
    expect(nextRelease(null)).toBe('0.1.0')
  })

  it('bumps patch by default, minor or major on request', () => {
    expect(nextRelease('1.0.1')).toBe('1.0.2')
    expect(nextRelease('1.0.1', 'minor')).toBe('1.1.0')
    expect(nextRelease('1.0.1', 'major')).toBe('2.0.0')
  })
})

describe('nextLocalBuild', () => {
  it('counts up from the builds already made for the same next release', () => {
    expect(nextLocalBuild('1.0.2', [])).toBe('1.0.2-local.1')
    expect(nextLocalBuild('1.0.2', ['1.0.2-local.1', '1.0.2-local.4', '1.0.2-local.2'])).toBe(
      '1.0.2-local.5',
    )
  })

  it('restarts the counter once a new release exists', () => {
    expect(nextLocalBuild('1.0.3', ['1.0.2-local.7', 'not-a-version', '1.0.3'])).toBe(
      '1.0.3-local.1',
    )
  })
})

describe('versionCore', () => {
  it('drops the pre-release part', () => {
    expect(versionCore('1.0.2-local.3')).toBe('1.0.2')
    expect(versionCore('1.0.2')).toBe('1.0.2')
  })
})
