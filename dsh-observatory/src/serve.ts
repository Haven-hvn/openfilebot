import { createServer } from 'node:http'
import { DEFAULT_STALE_MS, evaluateHealth } from './health.ts'
import { buildSnapshot, EMPTY_LIVE } from './snapshot.ts'
import { ObservatoryStore } from './store.ts'
import { page } from './ui.ts'

const dir = process.env['OBSERVATORY_DIR'] ?? '/data/observatory'
const host = process.env['DASHBOARD_HOST'] ?? '0.0.0.0'
const port = Number(process.env['DASHBOARD_PORT'] ?? 8787)
const maxStaleMs = Number(process.env['OBSERVATORY_STALE_MS'] ?? DEFAULT_STALE_MS)
const store = new ObservatoryStore(dir)

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === '/health') {
    const live = store.readFleetLive()
    const report = evaluateHealth(live, Date.now(), Number.isFinite(maxStaleMs) && maxStaleMs > 0 ? maxStaleMs : DEFAULT_STALE_MS)
    const { httpStatus, ...body } = report
    res.statusCode = httpStatus
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(body))
    return
  }
  if (url.pathname === '/snapshot') {
    const snap = buildSnapshot(store.readFleetLedger(), store.readFleetLive() ?? EMPTY_LIVE, {
      since: url.searchParams.get('since'),
      token: url.searchParams.get('token'),
      domain: url.searchParams.get('domain'),
    })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(snap))
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(page)
})

server.listen(port, host, () => {
  console.log(`dashboard listening on ${host}:${port}`)
})
