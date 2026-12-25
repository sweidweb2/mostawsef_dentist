import { describe, expect, it } from 'vitest'

import { shortError, UpdateStatusTracker } from '../src/update-status.js'

const NOW = new Date('2026-12-25T10:00:00.000Z')

describe('UpdateStatusTracker', () => {
  it('starts idle, or unsupported outside an installed build', () => {
    expect(new UpdateStatusTracker('0.1.2', true).snapshot()).toEqual({
      currentVersion: '0.1.2',
      lastCheckedAt: null,
      lastCheckManual: false,
      state: { kind: 'idle' },
    })
    const dev = new UpdateStatusTracker('0.0.0-dev', false)
    dev.checking(true, NOW)
    expect(dev.snapshot()).toMatchObject({ lastCheckedAt: null, state: { kind: 'unsupported' } })
  })

  it('records when a check started and whether it came from the button', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    tracker.checking(true, NOW)
    expect(tracker.snapshot()).toMatchObject({
      lastCheckedAt: NOW.toISOString(),
      lastCheckManual: true,
      state: { kind: 'checking' },
    })
    tracker.notAvailable()
    expect(tracker.snapshot().state).toEqual({ kind: 'up-to-date' })
  })

  it('follows a download to ready, with a clamped whole percent', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    tracker.checking(false, NOW)
    tracker.available('0.1.3')
    tracker.progress(41.6)
    expect(tracker.snapshot().state).toEqual({ kind: 'downloading', version: '0.1.3', percent: 42 })
    tracker.progress(140)
    expect(tracker.snapshot().state).toMatchObject({ percent: 100 })
    tracker.downloaded('0.1.3')
    expect(tracker.snapshot().state).toEqual({ kind: 'ready', version: '0.1.3' })
  })

  it('never hides a downloaded update behind a later check or an offline error', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    tracker.downloaded('0.1.3')
    tracker.checking(false, NOW)
    tracker.failed('net::ERR_INTERNET_DISCONNECTED')
    tracker.notAvailable()
    expect(tracker.snapshot()).toMatchObject({
      lastCheckedAt: NOW.toISOString(),
      state: { kind: 'ready', version: '0.1.3' },
    })
  })

  it('keeps a running download when another check starts', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    tracker.available('0.1.3')
    tracker.checking(true, NOW)
    expect(tracker.snapshot().state).toMatchObject({ kind: 'downloading' })
  })

  it('shows a failed check as an error and recovers on the next one', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    tracker.checking(true, NOW)
    tracker.failed('net::ERR_INTERNET_DISCONNECTED')
    expect(tracker.snapshot().state).toEqual({
      kind: 'error',
      message: 'net::ERR_INTERNET_DISCONNECTED',
    })
    tracker.checking(true, NOW)
    expect(tracker.snapshot().state).toEqual({ kind: 'checking' })
  })

  it('stays installing whatever arrives afterwards', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    tracker.downloaded('0.1.3')
    tracker.installing('0.1.3')
    tracker.downloaded('0.1.4')
    tracker.failed('boom')
    expect(tracker.snapshot().state).toEqual({ kind: 'installing', version: '0.1.3' })
  })

  it('hands out copies, not its own state', () => {
    const tracker = new UpdateStatusTracker('0.1.2', true)
    const snapshot = tracker.snapshot()
    snapshot.currentVersion = 'changed'
    expect(tracker.snapshot().currentVersion).toBe('0.1.2')
  })
})

describe('shortError', () => {
  it('keeps the first line only, capped', () => {
    expect(shortError('HttpError: 404\nbody: <html>…')).toBe('HttpError: 404')
    expect(shortError('x'.repeat(500))).toHaveLength(200)
    expect(shortError('')).toBe('Unknown error')
  })
})
