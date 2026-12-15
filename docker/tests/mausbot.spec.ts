import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  GUARD_MARKER,
  installStdoutGuard,
  stripImportFromNodeOptions,
} from '../mausbot/acp-stdout-guard.mjs'
import {
  HAVEN_AGENT_TOOL_DENY,
  buildChiefOfStaffIntro,
  buildChiefOfStaffSoul,
  loadFleetPlaybooks,
  loadPlaybook,
  parsePlaybook,
  playbookGaps,
} from '../mausbot/bot-focus-core.mjs'
import {
  buildIndexerPayload,
  ensureIndexers,
  validateManifest,
} from '../setup-indexers.mjs'
import {
  buildInitialOpenMausBotConfig,
  formatModelEnv,
  reconcileOpenMausBotFleet,
  resolveDefaultModelId,
  seedOpenMausBotConfig,
  shellQuote,
  writeModelEnv,
} from '../mausbot/seed-openmausbot-core.mjs'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-mausbot-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('seed-openmausbot', () => {
  it('selects spark/<MODEL_ID> when MODEL_BASE_URL is configured', () => {
    expect(resolveDefaultModelId({
      MODEL_BASE_URL: 'https://example.invalid/v1',
      MODEL_ID: 'solar-pro2',
      MODEL_ENV_FILE: join(makeTempDir(), 'absent.env'),
    })).toBe('spark/solar-pro2')
  })

  it('falls back to deepseek-official when MODEL_BASE_URL is absent', () => {
    const absent = join(makeTempDir(), 'absent.env')
    expect(resolveDefaultModelId({ MODEL_ENV_FILE: absent })).toBe('deepseek-official/deepseek-v4-flash')
    expect(resolveDefaultModelId({ MODEL_ENV_FILE: absent, MODEL_ID: 'deepseek-v4-pro' })).toBe('deepseek-official/deepseek-v4-pro')
  })

  it('reads persisted MODEL_* from model.env when env vars are absent', () => {
    const file = join(makeTempDir(), 'model.env')
    writeFileSync(file, "MODEL_BASE_URL='https://api.example.invalid/v1'\nMODEL_ID='qwen/test-model'\n")
    expect(resolveDefaultModelId({ MODEL_ENV_FILE: file })).toBe('spark/qwen/test-model')
    expect(resolveDefaultModelId({
      MODEL_ENV_FILE: file,
      MODEL_BASE_URL: 'https://override.invalid/v1',
      MODEL_ID: 'other',
    })).toBe('spark/other')
  })

  it('builds an OpenMausBot config with deepseek wrapper and zero secrets', () => {
    const cfg = buildInitialOpenMausBotConfig({
      MODEL_BASE_URL: 'https://api.example.invalid/v1',
      MODEL_ID: 'my-model',
      MODEL_API_KEY: 'super-secret-do-not-write',
      DEEPSEEK_API_KEY: 'sk-also-secret',
      OMB_SERVER_NAME: 'My Haven Box',
    })

    expect(cfg.computerName).toBe('My Haven Box')
    expect(cfg.defaultModelSelection).toEqual({ instanceId: 'deepseek', model: 'spark/my-model' })
    expect(cfg.newBotDefaults.profile.modelSelection).toEqual({ instanceId: 'deepseek', model: 'spark/my-model' })
    // Matches the one-hour DSH/ACP timers for slow local-model turns.
    expect(cfg.rooms).toEqual({ turnTimeoutMinutes: 60 })
    expect(cfg.instances.deepseek).toEqual({
      driver: 'deepseekAgent',
      displayName: 'Haven Web3 (dsh)',
      icon: { kind: 'preset', preset: 'deepseek' },
      config: { cli: '/opt/agent/dsh-acp-wrapper.sh' },
      environment: { DSH_HOME: '/data/dsh' },
    })
    // Registers isolated per-domain DSH harness engine instances.
    for (const domain of ['music', 'movies', 'tv', 'games', 'stepmania']) {
      const inst = cfg.instances[`dsh-${domain}`]
      expect(inst?.driver).toBe('deepseekAgent')
      expect(inst?.config?.cli).toBe('/opt/agent/dsh-acp-wrapper.sh')
      expect(inst?.environment?.DSH_HOME).toBe(`/data/domains/${domain}/dsh`)
      expect(inst?.environment?.HAVEN_DOMAIN).toBe(domain)
    }
    // Keeps PRODUCT_FLEET_ADDITIONS alive in OpenMausBot Settings.
    expect(cfg.instances.claude?.driver).toBe('claudeAgent')
    expect(cfg.instances.codex?.driver).toBe('codex')
    expect(cfg.instances.grok?.driver).toBe('grokAgent')

    const serialized = JSON.stringify(cfg)
    expect(serialized).not.toContain('super-secret-do-not-write')
    expect(serialized).not.toContain('sk-also-secret')
  })

  it('seeds config.json once and preserves existing user edits', () => {
    const dir = makeTempDir()
    const first = seedOpenMausBotConfig(dir, {
      MODEL_BASE_URL: 'https://example.invalid/v1',
      MODEL_ID: 'first-model',
    })
    expect(first.created).toBe(true)
    expect(existsSync(first.path)).toBe(true)

    writeFileSync(first.path, '{"computerName":"User Edited"}\n')
    const second = seedOpenMausBotConfig(dir, {
      MODEL_BASE_URL: 'https://example.invalid/v1',
      MODEL_ID: 'second-model',
    })
    expect(second.created).toBe(false)
    expect(readFileSync(first.path, 'utf8')).toBe('{"computerName":"User Edited"}\n')
  })

  it('idempotently reconciles missing dsh-<domain> instances on upgraded volumes without clobbering user settings', () => {
    const dir = makeTempDir()
    const cfgPath = join(dir, 'config.json')
    writeFileSync(cfgPath, JSON.stringify({
      computerName: 'Custom Box',
      instances: {
        deepseek: { driver: 'deepseekAgent', environment: { DSH_HOME: '/data/dsh' } },
        claude: { driver: 'claudeAgent', customFlag: true },
      },
    }, null, 2))

    const res = reconcileOpenMausBotFleet(cfgPath, {})
    expect(res.updated).toBe(true)
    expect(res.added).toEqual(['dsh-music', 'dsh-movies', 'dsh-tv', 'dsh-games', 'dsh-stepmania'])

    const after = JSON.parse(readFileSync(cfgPath, 'utf8'))
    expect(after.computerName).toBe('Custom Box')
    expect(after.instances.claude.customFlag).toBe(true)
    expect(after.instances['dsh-stepmania'].environment.DSH_HOME).toBe('/data/domains/stepmania/dsh')

    // Second reconciliation is a pure no-op.
    expect(reconcileOpenMausBotFleet(cfgPath, {})).toEqual({ updated: false, added: [] })
  })

  it('safely single-quotes model env vars with shell metacharacters', () => {
    expect(shellQuote(`a'b$c"d\`e`)).toBe(`'a'\\''b$c"d\`e'`)
    const text = formatModelEnv({
      MODEL_BASE_URL: 'https://example.invalid/v1',
      MODEL_ID: 'org/model:free',
      MODEL_API_KEY: `sk-test'$100`,
      MODEL_CONTEXT_WINDOW: '65536',
      MODEL_MAX_OUTPUT_TOKENS: '32768',
      MODEL_REASONING_EFFORT: 'low',
    })
    expect(text).toContain(`MODEL_BASE_URL='https://example.invalid/v1'`)
    expect(text).toContain(`MODEL_ID='org/model:free'`)
    expect(text).toContain(`MODEL_API_KEY='sk-test'\\''$100'`)
    // Size/effort knobs must survive container recreation with the rest.
    expect(text).toContain(`MODEL_CONTEXT_WINDOW='65536'`)
    expect(text).toContain(`MODEL_MAX_OUTPUT_TOKENS='32768'`)
    expect(text).toContain(`MODEL_REASONING_EFFORT='low'`)
    // Local endpoints need no key; the entrypoint supplies a placeholder.
    expect(formatModelEnv({ MODEL_ID: 'bonsai27b' })).toBe(`MODEL_ID='bonsai27b'\n`)

    const dir = makeTempDir()
    const envPath = join(dir, 'model.env')
    expect(writeModelEnv(envPath, { MODEL_ID: 'test-model' })).toBe(true)
    expect(readFileSync(envPath, 'utf8')).toBe(`MODEL_ID='test-model'\n`)
    expect(writeModelEnv(join(dir, 'empty.env'), {})).toBe(false)
  })
})

describe('phone pairing & spark-only model profile', () => {
  it('forwards OMB_PUBLIC_URL to the pair CLI so phones get a link and QR', () => {
    const script = readFileSync(new URL('../mausbot/mausbot-pair.sh', import.meta.url), 'utf8')
    expect(script).toContain('--public-url "$OMB_PUBLIC_URL"')
    expect(script).toContain('openmausbot pair "$@"')
  })

  it('ships spark-only (no local LM Studio provider) in the ACP patch', () => {
    const patch = readFileSync(new URL('../mausbot/profile.acp.patch.yml', import.meta.url), 'utf8')
    expect(patch).not.toContain('providers.lmstudio')
    expect(patch).not.toContain('LMSTUDIO_BASE_URL')
    // The default model selection remains the configured spark endpoint.
    expect(patch).toContain("process.env.MODEL_BASE_URL ? 'spark' : 'deepseek-official'")
  })
})

describe('web3 harness profile & entrypoint contracts', () => {
  it('wires storage-synapse (with autoFund + pieceLedgerPath), haven-aol, and calibration USDFC in the ACP patch', () => {
    const patch = readFileSync(new URL('../mausbot/profile.acp.patch.yml', import.meta.url), 'utf8')
    expect(patch).toContain('- id: storage-synapse')
    expect(patch).toContain('pieceLedgerPath: /data/synapse/pieces.json')
    expect(patch).toContain('autoFund: true')
    expect(patch).toContain('- id: haven-aol')
    expect(patch).toContain('keyStorePath: /data/haven-aol/keys.json')
    // wallet-tools must expose calibration USDFC instead of blanking tokens with `tokens: []`.
    expect(patch).not.toContain('tokens: []')
    expect(patch).toContain('0xb3042734b608a1B16e9e86B374A3f3e389B4cDf0')
    expect(patch).toContain('token: USDFC')
  })

  it('creates and chowns persistent haven-aol and synapse state directories in entrypoint.sh', () => {
    const entry = readFileSync(new URL('../mausbot/entrypoint.sh', import.meta.url), 'utf8')
    expect(entry).toContain('/data/haven-aol')
    expect(entry).toContain('/data/synapse')
    expect(entry).toContain('calibration USDFC')
  })

  it('keeps the headless profile.patch.yml in sync for calibration USDFC and persistent storage state', () => {
    const patch = readFileSync(new URL('../profile.patch.yml', import.meta.url), 'utf8')
    expect(patch).not.toContain('tokens: []')
    expect(patch).toContain('0xb3042734b608a1B16e9e86B374A3f3e389B4cDf0')
    expect(patch).toContain('pieceLedgerPath: /data/synapse/pieces.json')
    expect(patch).toContain('keyStorePath: /data/haven-aol/keys.json')
  })
})

describe('no-body-timeout preload', () => {
  it('uses one-hour undici timers and the wrapper marker', async () => {
    const preload = await import('../mausbot/no-body-timeout.cjs')
    expect(preload.ONE_HOUR_MS).toBe(3_600_000)
    expect(preload.MARKER).toBe('--require /opt/agent/no-body-timeout.cjs')
    // Importing without the marker must not install a global dispatcher.
    expect(typeof preload.install).toBe('function')
  })
})

describe('MausBot one-hour stream timeouts', () => {
  it('raises the openai-compat streaming idle timeout to one hour', () => {
    const conf = readFileSync(new URL('../mausbot/supervisord.conf', import.meta.url), 'utf8')
    expect(conf).toContain('OPENMAUS_OPENAI_COMPAT_IDLE_TIMEOUT_MS="3600000"')
  })
})


describe('bot-focus import gate', () => {
  // Regression: bot-focus logic used to run main() on import, so the Docker
  // build's import gate polled a not-yet-running OpenMausBot for 180s and
  // process.exit(1)'d the build. The core module must stay side-effect free;
  // only the thin bot-focus.mjs entry may execute, and nothing imports it.
  it('imports without running main (no health poll, no exit)', async () => {
    const mod = await import('../mausbot/bot-focus-core.mjs')
    expect(typeof mod.main).toBe('function')
    // The playbook is the sole source of Harold's soul — no second copy in code.
    expect(mod.loadPlaybook().soul).toContain('You are Harold')
    expect(mod.parsePlaybook).toBeTypeOf('function')
    // deepseekAgent (dsh) hard-fails on native:* denies, so only mcp:* tools are denied.
    expect(mod.HAVEN_AGENT_TOOL_DENY).toContain('mcp:agents:*')
    expect(mod.HAVEN_AGENT_TOOL_DENY.every(name => name.startsWith('mcp:'))).toBe(true)
  }, 10_000)
})

describe('bot-focus avatar backfill', () => {
  const focused = {
    soul: 'You are Harold',
    toolScope: { deny: ['mcp:agents:*'] },
    avatarUrl: '/api/attachments/a.webp',
  }

  it('leaves a complete bot alone', () => {
    expect(playbookGaps(focused, null)).toEqual({
      soulMissing: false, denyMissing: false, avatarMissing: false, avatarCropMissing: false,
    })
  })

  it('backfills an icon on a focused bot the module never linked one to', () => {
    const gaps = playbookGaps({ ...focused, avatarUrl: null }, null)
    expect(gaps.avatarMissing).toBe(true)
    expect(gaps.soulMissing).toBe(false)
    expect(gaps.denyMissing).toBe(false)
  })

  it('treats a cleared icon as a user edit once one was linked', () => {
    expect(playbookGaps({ ...focused, avatarUrl: null }, '/api/attachments/a.webp')
      .avatarMissing).toBe(false)
  })

  it('flags avatarCropMissing when a linked avatar still has unset or mascot crop', () => {
    expect(playbookGaps(focused, '/api/attachments/a.webp').avatarCropMissing).toBe(true)
    expect(playbookGaps({ ...focused, avatarCrop: 'mascot' }, '/api/attachments/a.webp').avatarCropMissing).toBe(true)
    expect(playbookGaps({ ...focused, avatarCrop: 'circle' }, '/api/attachments/a.webp').avatarCropMissing).toBe(false)
  })

  it('still reports soul and deny gaps on an unfocused bot', () => {
    expect(playbookGaps({ name: 'Harold' }, null)).toEqual({
      soulMissing: true, denyMissing: true, avatarMissing: true, avatarCropMissing: false,
    })
  })
})

describe('acp-stdout-guard', () => {
  it('strips only the guard import flag from NODE_OPTIONS', () => {
    expect(stripImportFromNodeOptions(`${GUARD_MARKER} --max-old-space-size=4096`)).toBe('--max-old-space-size=4096')
    expect(stripImportFromNodeOptions(`--trace-warnings ${GUARD_MARKER}`)).toBe('--trace-warnings')
    expect(stripImportFromNodeOptions(GUARD_MARKER)).toBe('')
    expect(stripImportFromNodeOptions('')).toBe('')
  })

  it('routes console.log/info/debug/dir/table to console.error and cleans NODE_OPTIONS', () => {
    const stderrCalls: unknown[][] = []
    const fakeConsole = {
      log: () => { throw new Error('stdout should not be called') },
      info: () => { throw new Error('stdout should not be called') },
      debug: () => { throw new Error('stdout should not be called') },
      dir: () => { throw new Error('stdout should not be called') },
      table: () => { throw new Error('stdout should not be called') },
      error: (...args: unknown[]) => { stderrCalls.push(args) },
    }
    const fakeEnv: Record<string, string | undefined> = {
      NODE_OPTIONS: `${GUARD_MARKER} --max-old-space-size=2048`,
    }

    installStdoutGuard(fakeConsole as unknown as Console, fakeEnv)
    fakeConsole.log('[prowlarr]', 'hello')
    fakeConsole.info('info-msg')
    fakeConsole.debug('debug-msg')

    expect(stderrCalls).toEqual([
      ['[prowlarr]', 'hello'],
      ['info-msg'],
      ['debug-msg'],
    ])
    expect(fakeEnv.NODE_OPTIONS).toBe('--max-old-space-size=2048')
  })

  it('disables DeepSeek Session-log upload in every profile layer', () => {
    for (const rel of ['../profile.patch.yml', '../mausbot/profile.acp.patch.yml', '../../native/herald.patch.yml']) {
      const patch = readFileSync(new URL(rel, import.meta.url), 'utf8')
      expect(patch).toMatch(/- id: session-log-deepseek\n  config:\n    enabled: false/)
    }
  })
})

describe('harold playbook', () => {
  const pb = new URL('../../playbooks/harold/', import.meta.url)

  it('ships bot.md whose referenced avatar and skills all exist', () => {
    const botMd = readFileSync(new URL('bot.md', pb), 'utf8')
    expect(botMd).toMatch(/^---\nbotmrr: 2\nname: Harold\n/)
    expect(botMd).toContain('avatar: avatars/harold-main.webp')
    for (const skill of ['release-gating', 'chaptering', 'acquisition', 'wallet-ops']) {
      expect(botMd).toContain(`- ${skill}`)
      const skillMd = readFileSync(new URL(`skills/${skill}/SKILL.md`, pb), 'utf8')
      expect(skillMd).toContain(`name: ${skill}`)
    }
  })

  it('keeps avatar within the 64KB playbook limit', () => {
    const avatar = new URL('avatars/harold-main.webp', pb)
    expect(existsSync(avatar)).toBe(true)
    expect(statSync(avatar).size).toBeLessThanOrEqual(64 * 1024)
    // WebP RIFF header.
    expect(readFileSync(avatar).subarray(0, 4).toString()).toBe('RIFF')
  })

  it('bakes the playbook into the image and announces it at first boot', () => {
    const dockerfile = readFileSync(new URL('../Dockerfile.mausbot', import.meta.url), 'utf8')
    expect(dockerfile).toContain('COPY playbooks/ /opt/playbooks/')
    const entrypoint = readFileSync(new URL('../mausbot/entrypoint.sh', import.meta.url), 'utf8')
    expect(entrypoint).toContain('/opt/playbooks/harold/bot.md')
  })
})

describe('multi-domain specialist playbooks', () => {
  it('loads all 5 domain playbooks with valid bot.md, domain.md cartridge, skills, and <=64KB RIFF WebP avatars', () => {
    const fleet = loadFleetPlaybooks({})
    expect(fleet.map(p => p.domainId)).toEqual(['music', 'movies', 'tv', 'games', 'stepmania'])
    expect(fleet.map(p => p.name)).toEqual(['Harold', 'Criterion', 'Showrunner', 'Romulus', 'Stepper'])

    for (const pb of fleet) {
      expect(pb.instanceId).toBe(`dsh-${pb.domainId}`)
      expect(pb.soul.length).toBeGreaterThan(200)
      expect(pb.domainMdPath).toBeTruthy()
      expect(readFileSync(pb.domainMdPath!, 'utf8').length).toBeGreaterThan(300)
      expect(pb.skills.length).toBeGreaterThanOrEqual(3)
      expect(pb.avatarFile).toBeTruthy()
      expect(existsSync(pb.avatarFile!)).toBe(true)
      expect(statSync(pb.avatarFile!).size).toBeLessThanOrEqual(64 * 1024)
      expect(readFileSync(pb.avatarFile!).subarray(0, 4).toString()).toBe('RIFF')
    }
  })

  it('ships each skill as the whole SKILL.md so the server frontmatter name check passes', () => {
    for (const pb of loadFleetPlaybooks({})) {
      for (const skill of pb.skills) {
        expect(skill.text.startsWith('---')).toBe(true)
        expect(skill.text).toContain(`name: ${skill.name}`)
        expect(skill.text).toMatch(/^description:\s*\S/m)
      }
    }
  })

  it('detects when a legacy bot needs modelSelection rebound from monolithic deepseek to dsh-<domain>', () => {
    const legacyBot = {
      name: 'Harold',
      soul: 'You are Harold',
      toolScope: { deny: ['mcp:agents:*'] },
      avatarUrl: '/api/attachments/a.webp',
      modelSelection: { instanceId: 'deepseek', model: 'spark/test' },
    }
    expect(playbookGaps(legacyBot, null, 'dsh-music').instanceNeedsBind).toBe(true)
    const boundBot = {
      ...legacyBot,
      modelSelection: { instanceId: 'dsh-music', model: 'spark/test' },
    }
    expect(playbookGaps(boundBot, null, 'dsh-music').instanceNeedsBind).toBe(false)
    // Never clobbers an explicit user switch to another provider family (e.g. claude).
    const userClaudeBot = {
      ...legacyBot,
      modelSelection: { instanceId: 'claude', model: 'claude-sonnet' },
    }
    expect(playbookGaps(userClaudeBot, null, 'dsh-music').instanceNeedsBind).toBe(false)
  })
})

describe('chief of staff fleet awareness & onboarding skill', () => {
  it('builds a fleet-aware soul listing all specialists, routine proposals, and indexer onboarding', () => {
    const playbooks = loadFleetPlaybooks()
    const ids = new Map([['music', 'bot-harold-1']])
    const soul = buildChiefOfStaffSoul(playbooks, ids)
    expect(soul).toContain('Harold')
    expect(soul).toContain('bot-harold-1')
    expect(soul).toContain('Criterion')
    expect(soul).toContain('Showrunner')
    expect(soul).toContain('daily playlist')
    expect(soul).toContain('indexer-onboarding')
  })

  it('builds a fleet intro card offering daily playlist routine and indexer onboarding', () => {
    const playbooks = loadFleetPlaybooks()
    const intro = buildChiefOfStaffIntro(playbooks)
    expect(intro.title).toContain('OpenFileBot')
    expect(intro.title).toContain('Chief of Staff')
    expect(intro.subtitle).toContain('Harold (music)')
    expect(intro.options).toContain('Set up a daily playlist routine for Harold')
    expect(intro.options).toContain('Connect a private tracker / indexer')
  })

  it('ships the neutral system indexer-onboarding SKILL.md with valid frontmatter', () => {
    const skillPath = new URL('../../playbooks/system/onboarding/SKILL.md', import.meta.url)
    expect(existsSync(skillPath)).toBe(true)
    const content = readFileSync(skillPath, 'utf8')
    expect(content).toMatch(/^---\r?\nname: indexer-onboarding\r?\n/)
    expect(content).toContain('/data/keys/indexers.json')
  })
})

describe('setup-indexers v2 declarative manifest', () => {
  it('rejects manifests with inline secret fields', () => {
    expect(() => validateManifest({
      version: 1,
      indexers: [{ name: 'Private', definition: 'priv', apikey: 'secret123' }],
    })).toThrow(/forbidden inline secret/i)
  })

  it('accepts valid secret-free manifests and defaults keyed priority to 15', () => {
    const m = validateManifest({
      version: 1,
      indexers: [{ name: 'MyTracker', definition: 'mytracker', domains: ['music'], keyFile: '/data/keys/mytracker.key' }],
    })
    expect(m.indexers[0]).toMatchObject({
      name: 'MyTracker',
      definition: 'mytracker',
      priority: 15,
      enable: true,
      keyFile: '/data/keys/mytracker.key',
    })
  })

  it('injects secrets from keyFile into matching Prowlarr schema fields without mutating schema', () => {
    const schema = {
      definitionName: 'mytracker',
      fields: [{ name: 'apiKey', value: '' }, { name: 'baseUrl', value: 'https://example.test' }],
      presets: [],
    }
    const payload = buildIndexerPayload(
      schema,
      { name: 'MyTracker', definition: 'mytracker', priority: 15, enable: true },
      { apikey: 'super-secret-val' },
    )
    expect(payload.fields[0].value).toBe('super-secret-val')
    expect(schema.fields[0].value).toBe('')
    expect(payload.priority).toBe(15)
  })

  it('idempotently ensures public and manifest indexers against a mocked Prowlarr API', async () => {
    const added: Array<{ name: string; definitionName: string; priority: number }> = []
    const api = async (method: string, path: string, body?: any) => {
      if (method === 'GET' && path === '/indexer/schema') {
        return {
          status: 200,
          json: [
            { definitionName: 'yts', fields: [] },
            { definitionName: 'mytracker', fields: [{ name: 'apikey', value: '' }] },
          ],
        }
      }
      if (method === 'GET' && path === '/indexer') {
        return { status: 200, json: [...added] }
      }
      if (method === 'POST' && path === '/indexer') {
        added.push(body)
        return { status: 201, json: { id: added.length, ...body } }
      }
      return { status: 404, json: null, text: 'not found' }
    }
    const manifest = validateManifest({
      version: 1,
      indexers: [{ name: 'MyTracker', definition: 'mytracker', keyFile: '/data/keys/mytracker.key' }],
    })
    const first = await ensureIndexers({
      api,
      manifest,
      readKey: () => ({ apikey: 'test-key' }),
      log: () => {},
    })
    expect(first.added).toContain('yts')
    expect(first.added).toContain('MyTracker')

    const second = await ensureIndexers({
      api,
      manifest,
      readKey: () => ({ apikey: 'test-key' }),
      log: () => {},
    })
    expect(second.added).toEqual([])
    expect(second.skipped).toContain('yts')
    expect(second.skipped).toContain('MyTracker')
  })
})
