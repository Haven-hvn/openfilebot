import type { LiveFile, ProbeError } from './snapshot.ts'

export const DEFAULT_STALE_MS = 90_000

const FAILING_STATE = /down|fatal|stop|exit|backoff|fail|error/i

export interface HealthReport {
  ok: boolean
  httpStatus: 200 | 503
  stale: boolean
  ageMs: number | null
  failing: string[]
  probeErrors: ProbeError[]
  status: LiveFile['status']
  domains: string[]
  xmtp?: LiveFile['xmtp']
}

export function evaluateHealth(live: LiveFile, now = Date.now(), maxStaleMs = DEFAULT_STALE_MS): HealthReport {
  const hasTs = typeof live.ts === 'number' && live.ts > 0
  const ageMs = hasTs ? Math.max(0, now - live.ts) : null
  const stale = !hasTs || (ageMs !== null && ageMs > maxStaleMs)

  const failing: string[] = []
  for (const row of live.status ?? []) {
    if (FAILING_STATE.test(String(row.state ?? ''))) {
      failing.push(row.program)
    }
  }
  if (live.xmtp && FAILING_STATE.test(String(live.xmtp.status ?? ''))) {
    failing.push('xmtp')
  }

  const ok = !stale && failing.length === 0
  const report: HealthReport = {
    ok,
    httpStatus: ok ? 200 : 503,
    stale,
    ageMs,
    failing,
    probeErrors: live.probeErrors ?? [],
    status: live.status ?? [],
    domains: (live.fleet ?? []).map(f => f.domain),
  }
  if (live.xmtp) {
    report.xmtp = live.xmtp
  }
  return report
}
