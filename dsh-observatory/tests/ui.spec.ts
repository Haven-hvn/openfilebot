import { describe, expect, it } from 'vitest'
import { page } from '../src/ui.ts'

describe('dashboard ui', () => {
  it('rebrands the page as OpenFileBot Fleet with honest posture badges', () => {
    expect(page).toContain('OpenFileBot Fleet')
    expect(page).not.toContain('dsh-haven web3 agent')
    expect(page).toContain('read-only · redacted')
    expect(page).toContain('fleet trust &amp; proof')
    expect(page).toContain('network-badge')
    expect(page).toContain('MAUSBOT ACTIVE')
    expect(page).toContain('xmtp-ind')
    expect(page).not.toContain('xmtp offline')
    expect(page).not.toContain('<select')
  })

  it('renders identity, fleet cards, proof strip, probe banner, and collapsible audit drawer', () => {
    expect(page).toContain("'/snapshot?since=' + encodeURIComponent(since)")
    expect(page).toContain('fetch(q)')
    for (const id of ['identity', 'fleet', 'status', 'downloads', 'treasury', 'balances', 'burn', 'tokens', 'revenue', 'launches', 'catalog']) {
      expect(page).toContain("'" + id + "'")
    }
    expect(page).toContain('fleet-cards')
    expect(page).toContain('proof-strip')
    expect(page).toContain('probe-errors')
    expect(page).toContain('audit-drawer')
    expect(page).toContain('haven-fund')
    for (const bot of ['Harold', 'Criterion', 'Showrunner', 'Romulus', 'Stepper']) {
      expect(page).toContain(bot)
    }
  })

  it('avoids misleading $ formatting on testnet', () => {
    expect(page).toContain("network === 'mainnet'")
    expect(page).toContain('units (testnet)')
  })

  it('ships the haven design tokens', () => {
    expect(page).toContain('#f9f6f1')
    expect(page).toContain('#ff7329')
    expect(page).toContain('Geist Mono')
    expect(page).toContain('tabular-nums')
  })
})

describe('autonomous goals panel', () => {
  it('renders Autonomous Goals and Todo stages panels', () => {
    expect(page).toContain("'goals'")
    expect(page).toContain("'todos'")
    expect(page).toContain('Autonomous Goals')
  })
})
