import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { EMPTY_LIVE, redact } from './snapshot.ts'
import type { DomainFleetRow, LedgerRow, LiveFile } from './snapshot.ts'

const MAX_BYTES = 8 * 1024 * 1024

export class ObservatoryStore {
  readonly dir: string
  readonly ledgerPath: string
  readonly livePath: string

  constructor(dir: string) {
    this.dir = dir
    mkdirSync(dir, { recursive: true })
    this.ledgerPath = join(dir, 'events.jsonl')
    this.livePath = join(dir, 'live.json')
  }

  append(row: LedgerRow): void {
    this.rotate()
    const clean = redact(row) as LedgerRow
    appendFileSync(this.ledgerPath, `${JSON.stringify(clean)}\n`)
  }

  readLedger(): LedgerRow[] {
    return this.readLedgerFile(this.ledgerPath)
  }

  /**
   * Read root ledger + all per-domain ledgers under `<dir>/domains/<domain>/events.jsonl`,
   * sorted chronologically and tagged with `domain`.
   */
  readFleetLedger(): LedgerRow[] {
    const rows = [...this.readLedger()]
    for (const { domain, dir: domDir } of this.listDomainDirs()) {
      const domRows = this.readLedgerFile(join(domDir, 'events.jsonl')).map(r => ({
        ...r,
        domain: r.domain ?? domain,
      }))
      rows.push(...domRows)
    }
    rows.sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0))
    return rows
  }

  writeLive(live: LiveFile): void {
    const clean = redact(live) as LiveFile
    const tmp = `${this.livePath}.tmp`
    writeFileSync(tmp, JSON.stringify(clean))
    renameSync(tmp, this.livePath)
  }

  readLive(): LiveFile {
    return this.readLiveFile(this.livePath)
  }

  /**
   * Roll up root `live.json` + every `<dir>/domains/<domain>/live.json` into one
   * unified multi-domain `LiveFile` with a per-domain `fleet` summary table.
   */
  readFleetLive(): LiveFile {
    const domainDirs = this.listDomainDirs()
    if (domainDirs.length === 0) return this.readLive()

    const rootLive = this.readLive()
    let latestTs = rootLive.ts
    let status = rootLive.status
    const downloads = [...rootLive.downloads]
    const catalog = [...rootLive.catalog]
    const goals = [...(rootLive.goals ?? [])]
    const todos = [...(rootLive.todos ?? [])]
    const probeErrors = [...(rootLive.probeErrors ?? [])]
    const fleet: DomainFleetRow[] = []

    let totalValueUsd = 0
    let dailyBurnUsd = 0
    let minRunway = Number.POSITIVE_INFINITY
    let anyTreasury = false

    for (const { domain, dir: domDir } of domainDirs) {
      const sub = this.readLiveFile(join(domDir, 'live.json'))
      if (sub.ts > latestTs) {
        latestTs = sub.ts
        if (sub.status.length > 0) status = sub.status
      } else if (status.length === 0 && sub.status.length > 0) {
        status = sub.status
      }

      for (const dl of sub.downloads) {
        // Global qBittorrent rows repeat across domains; keep domain-specific download records + deduplicate qbit rows.
        if (dl.client === 'download') {
          downloads.push({ ...dl, domain })
        } else if (downloads.length === 0) {
          downloads.push(dl)
        }
      }
      for (const c of sub.catalog) catalog.push({ ...c, domain: c.domain ?? domain })
      for (const g of sub.goals ?? []) goals.push({ ...g, domain: g.domain ?? domain })
      for (const t of sub.todos ?? []) todos.push({ ...t, domain: t.domain ?? domain })
      for (const e of sub.probeErrors ?? []) probeErrors.push({ ...e, domain: e.domain ?? domain })

      if (sub.treasury) {
        anyTreasury = true
        totalValueUsd += sub.treasury.totalValueUsd ?? 0
        dailyBurnUsd += sub.treasury.dailyBurnUsd ?? 0
        if (Number.isFinite(sub.treasury.runwayDays) && sub.treasury.runwayDays < minRunway) {
          minRunway = sub.treasury.runwayDays
        }
      }

      const activeGoals = (sub.goals ?? []).filter(g => g.phase && g.phase !== 'cleared' && g.phase !== 'completed').length
      fleet.push({
        domain,
        treasuryState: sub.treasury?.state ?? 'unfunded',
        totalValueUsd: sub.treasury?.totalValueUsd ?? 0,
        runwayDays: sub.treasury?.runwayDays ?? 0,
        catalogCount: sub.catalog.length,
        activeGoals,
        ...(sub.identity?.agentId ? { agentId: sub.identity.agentId } : {}),
        ...(sub.identity?.owner ? { owner: sub.identity.owner } : {}),
      })
    }

    return {
      ts: latestTs,
      fleet,
      status,
      downloads,
      treasury: anyTreasury
        ? {
            state: `${fleet.length} domains`,
            totalValueUsd,
            dailyBurnUsd,
            runwayDays: Number.isFinite(minRunway) ? minRunway : 0,
          }
        : rootLive.treasury,
      catalog,
      identity: rootLive.identity,
      xmtp: rootLive.xmtp,
      goals,
      todos,
      probeErrors,
    }
  }

  private listDomainDirs(): Array<{ domain: string; dir: string }> {
    const domainsRoot = join(this.dir, 'domains')
    if (!existsSync(domainsRoot)) return []
    try {
      return readdirSync(domainsRoot, { withFileTypes: true })
        .filter(e => e.isDirectory() && !e.name.startsWith('.'))
        .map(e => ({ domain: e.name, dir: join(domainsRoot, e.name) }))
        .sort((a, b) => a.domain.localeCompare(b.domain))
    } catch {
      return []
    }
  }

  private readLedgerFile(filePath: string): LedgerRow[] {
    try {
      return readFileSync(filePath, 'utf8')
        .split('\n')
        .filter(line => line.trim() !== '')
        .map(line => JSON.parse(line) as LedgerRow)
    } catch {
      return []
    }
  }

  private readLiveFile(filePath: string): LiveFile {
    try {
      return { ...EMPTY_LIVE, ...(JSON.parse(readFileSync(filePath, 'utf8')) as LiveFile) }
    } catch {
      return { ...EMPTY_LIVE }
    }
  }

  private rotate(): void {
    try {
      if (statSync(this.ledgerPath).size < MAX_BYTES) return
      renameSync(this.ledgerPath, `${this.ledgerPath}.1`)
    } catch {
      // first write
    }
  }
}
