/**
 * dsh-tool-stepmania — StepMania / Etterna simfile & pack tools for DeepSeek Harness.
 *
 * Exposes three domain-specialist tools (mounted ONLY in the `acp-stepmania` profile):
 *   1. `stepmania_search`       — Query EtternaOnline pack catalog APIs by keyword/skillset.
 *   2. `stepmania_inspect_pack` — Parse `.sm`/`.ssc` simfiles, verify audio/art assets,
 *                                 check BPMs & chart meters, and produce the canonical
 *                                 Haven filename + <=2048B `payload.x` JSON for Arkiv.
 *   3. `stepmania_package_pack` — Deterministically package a verified StepMania directory
 *                                 into `PackName/SongName/...` inside `{pack}+{scope}+{mode}.smpack.zip`
 *                                 and compute its plaintext SHA-256 for Tier-1 Arkiv dedup.
 *
 * @module dsh-tool-stepmania
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { inspectStepmaniaDirectory, toHavenFieldSlug } from './simfile.ts'

export * from './simfile.ts'

const execFileAsync = promisify(execFile)

export const name = 'tool-stepmania'
export const inject = ['tools'] as const

export interface Config {
  readonly etternaApiUrl?: string
  readonly timeoutMs?: number
}

export const Config: z<Config> = z.object({
  etternaApiUrl: z.string().default('https://api.etternaonline.com/v2/packs'),
  timeoutMs: z.number().default(12_000),
})

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolveHash(hash.digest('hex')))
  })
}

async function createZipArchive(stagingParentDir: string, folderName: string, outputZipPath: string): Promise<void> {
  mkdirSync(dirname(outputZipPath), { recursive: true })
  if (existsSync(outputZipPath)) rmSync(outputZipPath, { force: true })

  // Prefer `python3 -m zipfile` (guaranteed in Dockerfile.mausbot alongside python3-mutagen)
  // with fallback to `zip -r` if python3 is unavailable.
  const pyScript = [
    'import os, sys, zipfile',
    'src_root, folder, dst = sys.argv[1], sys.argv[2], sys.argv[3]',
    'base = os.path.join(src_root, folder)',
    'files = []',
    'for r, ds, fs in os.walk(base):',
    '    ds.sort(); fs.sort()',
    '    for f in fs:',
    '        full = os.path.join(r, f)',
    '        rel = os.path.relpath(full, src_root).replace("\\\\", "/")',
    '        files.append((full, rel))',
    'with zipfile.ZipFile(dst, "w", compression=zipfile.ZIP_DEFLATED) as zf:',
    '    for full, rel in files:',
    '        zi = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))',
    '        zi.compress_type = zipfile.ZIP_DEFLATED',
    '        zi.external_attr = 0o644 << 16',
    '        with open(full, "rb") as fh:',
    '            zf.writestr(zi, fh.read())',
  ].join('\n')

  try {
    await execFileAsync('python3', ['-c', pyScript, stagingParentDir, folderName, outputZipPath], { timeout: 120_000 })
  } catch {
    await execFileAsync('zip', ['-r', '-q', outputZipPath, folderName], { cwd: stagingParentDir, timeout: 120_000 })
  }
}

export function apply(ctx: Context, config: Config): void {
  const apiUrl = config.etternaApiUrl ?? 'https://api.etternaonline.com/v2/packs'
  const timeoutMs = config.timeoutMs ?? 12_000

  // ── Tool 1: stepmania_search ─────────────────────────────────────────
  ctx.effect(() =>
    ctx.tools.register(
      defineTool({
        name: 'stepmania_search',
        description:
          'Search public StepMania / Etterna simfile pack catalogs (EtternaOnline API) by pack name, artist, or chart skillset. Returns pack names, sizes, average MSD difficulty ratings, and direct download/mirror URLs usable with download_file.',
        parameters: {
          query: {
            type: 'string',
            description: 'Pack name, charter, or skillset keyword (e.g. "DDR", "ITG", "Otaku", "Stamina").',
          },
          limit: {
            type: 'number',
            description: 'Maximum results to return (default 10, max 25).',
          },
        },
        output: {
          schema: { type: 'string' },
          render(_args: unknown, value: string) {
            return [{ type: 'text', text: value }] as never
          },
        },
        execute: async (args: { query: string; limit?: number }) => {
          const q = String(args.query ?? '').trim()
          if (!q) return 'Provide a non-empty `query` string to search StepMania packs.'
          const limit = Math.max(1, Math.min(25, Number(args.limit ?? 10) || 10))
          try {
            const url = new URL(apiUrl)
            url.searchParams.set('filter[search]', q)
            url.searchParams.set('page[size]', String(limit))
            const res = await fetch(url, {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(timeoutMs),
            })
            if (!res.ok) {
              return `EtternaOnline catalog returned HTTP ${res.status}. Fall back to prowlarr_search with query "${q} stepmania" or ask the user for a direct pack URL.`
            }
            const body = (await res.json()) as { data?: Array<Record<string, unknown>> }
            const items = Array.isArray(body?.data) ? body.data.slice(0, limit) : []
            if (items.length === 0) {
              return `No StepMania packs matched "${q}" on EtternaOnline. Try a broader pack keyword or search torrents via prowlarr_search.`
            }
            const lines = items.map((entry, idx) => {
              const attrs = (entry['attributes'] ?? entry) as Record<string, unknown>
              const packName = String(attrs['name'] ?? attrs['packname'] ?? `pack-${idx + 1}`)
              const avg = attrs['overall'] ?? attrs['average'] ?? 'n/a'
              const sizeMb = attrs['size'] ? `${Math.round(Number(attrs['size']) / (1024 * 1024))} MB` : 'size unknown'
              const dl = String(attrs['download'] ?? attrs['mirror'] ?? '')
              return `${idx + 1}. ${packName} (MSD avg: ${avg}, ${sizeMb})${dl ? `\n   downloadUrl: ${dl}` : ''}`
            })
            return `StepMania Pack Hits for "${q}" (${items.length}):\n${lines.join('\n')}`
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            return `StepMania catalog probe failed (${msg}). Fall back to prowlarr_search or direct archive URL via download_file.`
          }
        },
      }),
    ),
  )

  // ── Tool 2: stepmania_inspect_pack ───────────────────────────────────
  ctx.effect(() =>
    ctx.tools.register(
      defineTool({
        name: 'stepmania_inspect_pack',
        description:
          'Inspect an unpacked StepMania pack or song directory on disk. Parses all .sm and .ssc simfiles, verifies playable audio (.ogg/.mp3/.wav/.flac), banners, backgrounds, BPM ranges, step types, and difficulty meters, and outputs the canonical Haven filename plus the ready-to-use `payload.x` JSON for `arkiv_create_entity` (`grp: "haven.game.stepmania"`). Always run BEFORE sealing.',
        parameters: {
          path: {
            type: 'string',
            description: 'Absolute path to the unpacked StepMania pack or song folder.',
          },
          packName: {
            type: 'string',
            description: 'Optional human-readable pack title override.',
          },
        },
        output: {
          schema: { type: 'string' },
          render(_args: unknown, value: string) {
            return [{ type: 'text', text: value }] as never
          },
        },
        execute: async (args: { path: string; packName?: string }) => {
          const target = resolve(String(args.path ?? '').trim())
          const report = inspectStepmaniaDirectory(target, args.packName)
          return JSON.stringify(
            {
              valid: report.valid,
              packName: report.packName,
              canonicalFilename: report.canonicalFilename,
              arkivGroup: 'haven.game.stepmania',
              contentType: 'application/zip',
              songCount: report.songCount,
              totalCharts: report.totalCharts,
              formats: report.formats,
              stepsTypes: report.stepsTypes,
              bpmRange: report.bpmRange,
              difficultySummary: report.difficultySummary,
              issues: report.issues,
              arkivPayloadX: report.arkivExtraPayload,
            },
            null,
            2,
          )
        },
      }),
    ),
  )

  // ── Tool 3: stepmania_package_pack ───────────────────────────────────
  ctx.effect(() =>
    ctx.tools.register(
      defineTool({
        name: 'stepmania_package_pack',
        description:
          'Validate and package a StepMania pack/song directory into a clean, deterministic `{pack}+{scope}+{mode}.smpack.zip` normalized under `<PackFolder>/<SongFolder>/*` so a buyer can unzip directly into StepMania/Etterna `Songs/`. Refuses invalid packs (missing audio or 0 charts). Returns output zip path, byte size, plaintext `sha256_ct`, and `arkivPayloadX`.',
        parameters: {
          sourceDir: {
            type: 'string',
            description: 'Path to the unpacked StepMania pack or single-song directory.',
          },
          outputDir: {
            type: 'string',
            description: 'Directory where the canonical `.smpack.zip` will be written.',
          },
          packName: {
            type: 'string',
            description: 'Optional pack folder name override.',
          },
        },
        output: {
          schema: { type: 'string' },
          render(_args: unknown, value: string) {
            return [{ type: 'text', text: value }] as never
          },
        },
        execute: async (args: { sourceDir: string; outputDir: string; packName?: string }) => {
          const src = resolve(String(args.sourceDir ?? '').trim())
          const outDir = resolve(String(args.outputDir ?? '').trim())
          const report = inspectStepmaniaDirectory(src, args.packName)
          if (!report.valid) {
            throw new Error(
              `Refusing to package invalid StepMania pack (${report.issues.join('; ') || 'validation failed'})`,
            )
          }

          const stageRoot = mkdtempSync(join(tmpdir(), 'haven-smpack-'))
          try {
            const topFolder = toHavenFieldSlug(report.packName, 'stepmania_pack')
            const packStageDir = join(stageRoot, topFolder)
            mkdirSync(packStageDir, { recursive: true })

            for (const song of report.songs) {
              const songSrcDir = dirname(song.simfilePath)
              const destSongDir = join(packStageDir, basename(songSrcDir))
              cpSync(songSrcDir, destSongDir, { recursive: true })
            }

            const zipPath = join(outDir, report.canonicalFilename)
            await createZipArchive(stageRoot, topFolder, zipPath)
            const bytes = statSync(zipPath).size
            const sha256 = await sha256File(zipPath)

            return JSON.stringify(
              {
                archivePath: zipPath,
                canonicalFilename: report.canonicalFilename,
                bytes,
                sha256Plaintext: sha256,
                arkivGroup: 'haven.game.stepmania',
                contentType: 'application/zip',
                songCount: report.songCount,
                totalCharts: report.totalCharts,
                arkivPayloadX: report.arkivExtraPayload,
              },
              null,
              2,
            )
          } finally {
            rmSync(stageRoot, { recursive: true, force: true })
          }
        },
      }),
    ),
  )
}
