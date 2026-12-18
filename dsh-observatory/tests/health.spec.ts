import { describe, expect, it } from 'vitest'
import { evaluateHealth } from '../src/health.ts'
import { EMPTY_LIVE } from '../src/snapshot.ts'

describe('observatory /health evaluation', () => {
  it('returns 200 when live state is fresh and all monitored daemons are running', () => {
    const now = 1_700_000_000_000
    const report = evaluateHealth(
      {
        ...EMPTY_LIVE,
        ts: now - 5_000,
        status: [
          { program: 'prowlarr', state: 'RUNNING' },
          { program: 'qbittorrent', state: 'RUNNING' },
        ],
        xmtp: null,
      },
      now,
    )
    expect(report.ok).toBe(true)
    expect(report.httpStatus).toBe(200)
    expect(report.stale).toBe(false)
    expect(report.failing).toEqual([])
    expect('xmtp' in report).toBe(false)
  })

  it('returns 503 when live state is missing or stale', () => {
    const now = 1_700_000_000_000
    const missing = evaluateHealth({ ...EMPTY_LIVE, ts: 0 }, now)
    expect(missing.ok).toBe(false)
    expect(missing.httpStatus).toBe(503)
    expect(missing.stale).toBe(true)

    const stale = evaluateHealth({ ...EMPTY_LIVE, ts: now - 120_000 }, now, 90_000)
    expect(stale.ok).toBe(false)
    expect(stale.httpStatus).toBe(503)
    expect(stale.stale).toBe(true)
  })

  it('returns 503 with failing component names when a daemon is DOWN', () => {
    const now = 1_700_000_000_000
    const report = evaluateHealth(
      {
        ...EMPTY_LIVE,
        ts: now - 1_000,
        status: [
          { program: 'prowlarr', state: 'DOWN' },
          { program: 'qbittorrent', state: 'RUNNING' },
        ],
      },
      now,
    )
    expect(report.ok).toBe(false)
    expect(report.httpStatus).toBe(503)
    expect(report.failing).toEqual(['prowlarr'])
  })

  it('does not treat absent XMTP as failing, but flags explicit XMTP error state', () => {
    const now = 1_700_000_000_000
    const okAbsent = evaluateHealth({ ...EMPTY_LIVE, ts: now - 1_000, xmtp: null }, now)
    expect(okAbsent.ok).toBe(true)
    expect(okAbsent.failing).toEqual([])

    const badXmtp = evaluateHealth({ ...EMPTY_LIVE, ts: now - 1_000, xmtp: { status: 'error', reason: 'timeout' } }, now)
    expect(badXmtp.ok).toBe(false)
    expect(badXmtp.httpStatus).toBe(503)
    expect(badXmtp.failing).toEqual(['xmtp'])
  })
})
