import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { refreshLive } from './live.ts'
import type { CatalogRow, GoalViewRow, IdentityRow, LedgerRow, TodoViewRow, TreasuryPill } from './snapshot.ts'
import { goalRowFromChange, summarizeTodos } from './snapshot.ts'
import { ObservatoryStore } from './store.ts'

export const name = 'observatory'
export const inject = [] as const

export interface Config {
  dir?: string
  domain?: string
  pollMs?: number
  qbittorrentUrl?: string
  prowlarrUrl?: string
  supervisorSock?: string
  downloadStore?: string
}

export const Config: z<Config> = z.object({
  dir: z.string().default('/data/observatory'),
  domain: z.string(),
  pollMs: z.number().default(15_000),
  qbittorrentUrl: z.string().default('http://127.0.0.1:8080'),
  prowlarrUrl: z.string().default('http://127.0.0.1:9696'),
  supervisorSock: z.string().default('/data/supervisor.sock'),
  downloadStore: z.string().default('/data/downloads/downloads.json'),
})

export function apply(ctx: Context, config: Config): void {
  const store = new ObservatoryStore(config.dir ?? '/data/observatory')
  const domainTag = config.domain?.trim() || undefined
  const appendRow = (row: LedgerRow) => store.append(domainTag ? { domain: domainTag, ...row } : row)
  const catalog = new Map<string, CatalogRow>()
  let treasury: TreasuryPill | null = null
  let identity: IdentityRow | null = null
  let xmtp: { status: string; reason?: string } | null = null
  const goals = new Map<string, GoalViewRow>()
  const todos = new Map<string, TodoViewRow>()
  const on = ctx.on.bind(ctx) as (event: string, fn: (payload: Record<string, unknown>) => void) => void

  on('treasury/expense', expense => {
    const row: LedgerRow = {
      ts: Number(expense['timestamp'] ?? Date.now()),
      kind: 'burn',
      category: String(expense['category'] ?? 'tools'),
      amount: Number(expense['amount'] ?? 0),
      token: typeof expense['token'] === 'string' ? expense['token'] : undefined,
    }
    appendRow(row)
    if (expense['category'] === 'inference') {
      appendRow({
        ts: row.ts,
        kind: 'tokens',
        usd: row.amount,
        amount: row.amount,
        tokens: typeof expense['tokens'] === 'number' ? expense['tokens'] : undefined,
        model: typeof expense['model'] === 'string' ? expense['model'] : undefined,
        token: row.token,
      })
    }
  })

  on('treasury/state-changed', change => {
    const report = (change['report'] ?? {}) as Record<string, unknown>
    treasury = {
      ...(domainTag ? { domain: domainTag } : {}),
      state: String(change['current'] ?? report['state'] ?? 'unknown'),
      totalValueUsd: Number(report['totalValueUsd'] ?? 0),
      dailyBurnUsd: Number(report['dailyBurnUsd'] ?? 0),
      runwayDays: Number(report['runwayDays'] ?? 0),
      budget: report['budget'],
    }
    appendRow({
      ts: Date.now(),
      kind: 'state',
      previous: String(change['previous'] ?? ''),
      current: String(change['current'] ?? ''),
    })
  })

  on('wallet/balances', payload => {
    const balances = Array.isArray(payload['balances']) ? payload['balances'] as Array<Record<string, unknown>> : []
    const address = typeof payload['address'] === 'string' ? payload['address'] : undefined
    for (const balance of balances) {
      appendRow({
        ts: Date.now(),
        kind: 'balance',
        chain: String(balance['chain'] ?? ''),
        token: String(balance['token'] ?? ''),
        amount: Number(balance['amount'] ?? 0),
        usd: Number(balance['usd'] ?? balance['usdEstimate'] ?? 0),
        address,
      })
    }
  })

  on('bankr/launched', payload => {
    appendRow({
      ts: Date.now(),
      kind: 'launch',
      chain: String(payload['chain'] ?? ''),
      token: typeof payload['token'] === 'string' ? payload['token'] : undefined,
      symbol: typeof payload['symbol'] === 'string' ? payload['symbol'] : undefined,
      tx: typeof payload['tx'] === 'string' ? payload['tx'] : undefined,
      factory: typeof payload['launchpadId'] === 'string' ? payload['launchpadId'] : undefined,
      seedUsd: typeof payload['seedUsd'] === 'number' ? payload['seedUsd'] : undefined,
    })
  })

  on('bankr/claimed', payload => {
    appendRow({
      ts: Date.now(),
      kind: 'revenue',
      stream: 'bankr-fees',
      amount: Number(payload['amount'] ?? 0),
      token: typeof payload['token'] === 'string' ? payload['token'] : undefined,
      tx: typeof payload['tx'] === 'string' ? payload['tx'] : undefined,
      chain: typeof payload['chain'] === 'string' ? payload['chain'] : undefined,
    })
  })

  on('catalog/upsert', payload => {
    const cid = String(payload['cid'] ?? '')
    if (!cid) return
    const prev = catalog.get(cid)
    const gate = payload['gate']
    catalog.set(cid, {
      cid,
      gate: gate === 'aol' || gate === 'nft' || gate === 'memecoin' || gate === 'datadao' ? gate : (prev?.gate ?? 'none'),
      provider: typeof payload['provider'] === 'string' ? payload['provider'] : prev?.provider,
      expiresAt: typeof payload['expiresAt'] === 'number' ? payload['expiresAt'] : prev?.expiresAt,
      redundancy: typeof payload['redundancy'] === 'number' ? payload['redundancy'] : prev?.redundancy,
      token: typeof payload['token'] === 'string' ? payload['token'] : prev?.token,
      chain: typeof payload['chain'] === 'string' ? payload['chain'] : prev?.chain,
      threshold: typeof payload['threshold'] === 'string' ? payload['threshold'] : prev?.threshold,
    })
  })

  on('synapse/pinned', payload => {
    const cid = String(payload['cid'] ?? '')
    if (!cid) return
    const prev = catalog.get(cid)
    catalog.set(cid, { cid, gate: prev?.gate ?? 'none', provider: prev?.provider, expiresAt: prev?.expiresAt, redundancy: prev?.redundancy, token: prev?.token, chain: prev?.chain, threshold: prev?.threshold })
  })

  on('synapse/funded', payload => {
    const chain = String(payload['chain'] ?? 'filecoin-calibration')
    const totalUsdfc = Number(payload['totalDepositedUsdfc'] ?? 0)
    const totalRaw = Number(payload['totalDepositedRaw'] ?? 0)
    // Prefer human-formatted USDFC units over raw 18-decimal wei.
    const amount = Number.isFinite(totalUsdfc) && totalUsdfc > 0
      ? totalUsdfc
      : (Number.isFinite(totalRaw) ? totalRaw / 1e18 : 0)
    const isTestnet = ['314159', 'filecoin-calibration', '11155111', 'sepolia', '84532', 'base-sepolia'].includes(chain.toLowerCase())
    const tx = typeof payload['txHash'] === 'string'
      ? payload['txHash']
      : typeof payload['allowanceTxHash'] === 'string'
        ? payload['allowanceTxHash']
        : undefined
    appendRow({
      ts: Date.now(),
      kind: 'balance',
      chain,
      token: 'USDFC_PAY',
      amount,
      usd: isTestnet ? 0 : (Number.isFinite(totalUsdfc) ? Math.round(totalUsdfc * 1_000_000) : 0),
      address: typeof payload['address'] === 'string' ? payload['address'] : undefined,
      tx,
    })
  })

  on('erc8004/registered', payload => {
    identity = {
      ...(domainTag ? { domain: domainTag } : {}),
      agentId: payload['agentId'] !== undefined ? String(payload['agentId']) : undefined,
      tokenUri: typeof payload['tokenUri'] === 'string' ? payload['tokenUri'] : undefined,
      tx: typeof payload['txHash'] === 'string' ? payload['txHash'] : undefined,
      owner: typeof payload['owner'] === 'string' ? payload['owner'] : undefined,
      chain: typeof payload['chain'] === 'string' || typeof payload['chain'] === 'number'
        ? String(payload['chain'])
        : typeof payload['chainId'] === 'string' || typeof payload['chainId'] === 'number'
          ? String(payload['chainId'])
          : 'sepolia',
    }
  })

  on('xmtp/status', payload => {
    xmtp = { status: String(payload['status'] ?? 'unknown'), reason: typeof payload['reason'] === 'string' ? payload['reason'] : undefined }
  })

  on('goal/changed', payload => {
    const change = (payload['change'] ?? {}) as Record<string, unknown>
    const agent = payload['agent'] as { session?: { id?: string }; id?: string } | undefined
    const sessionId = String(agent?.session?.id ?? agent?.id ?? 'unknown')
    goals.set(sessionId, goalRowFromChange(sessionId, change, goals.get(sessionId)))
  })

  on('goal/activation-changed', payload => {
    const sessionId = String(payload['sessionId'] ?? 'unknown')
    const goal = payload['goal'] as Record<string, unknown> | undefined
    const prev = goals.get(sessionId) ?? { sessionId }
    goals.set(sessionId, { ...prev, activation: typeof goal?.['activation'] === 'string' ? goal['activation'] : prev.activation, goalId: typeof goal?.['id'] === 'string' ? goal['id'] : prev.goalId })
  })

  ;(ctx.on as (e: string, fn: (...a: unknown[]) => void) => void)('session/event', (session, event) => {
    const ev = event as { type?: string; data?: { todos?: { content: string; status: string }[] } }
    if (ev?.type !== 'todo/write') return
    const sessionId = String((session as { id?: string })?.id ?? 'unknown')
    todos.set(sessionId, summarizeTodos(sessionId, ev.data?.todos ?? []))
  })

  const tick = () => {
    void refreshLive({
      qbittorrentUrl: config.qbittorrentUrl ?? 'http://127.0.0.1:8080',
      prowlarrUrl: config.prowlarrUrl ?? 'http://127.0.0.1:9696',
      supervisorSock: config.supervisorSock ?? '/data/supervisor.sock',
      downloadStore: config.downloadStore ?? '/data/downloads/downloads.json',
    }, [...catalog.values()], treasury, identity, xmtp, [...goals.values()], [...todos.values()])
      .then(live => store.writeLive(live))
      .catch(err => {
        console.error('[observatory] failed to refresh/write live snapshot:', err instanceof Error ? err.message : String(err))
      })
  }
  tick()
  const timer = setInterval(tick, config.pollMs ?? 15_000)
  ctx.on('dispose', () => clearInterval(timer))
}
