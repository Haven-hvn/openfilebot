import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { inspectSimfile, inspectStepmaniaDirectory, parseBpmRange, toHavenFieldSlug } from '../src/simfile.ts'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-stepmania-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

const SAMPLE_SM = `
#TITLE:MAX 300;
#SUBTITLE:(Super-Max-Me Mix);
#ARTIST:OMEGA;
#BANNER:banner.png;
#BACKGROUND:bg.png;
#MUSIC:max300.ogg;
#OFFSET:-0.028;
#BPMS:0.000=300.000;
#STOPS:140.000=1.200;
//---------------dance-single - Konami----------------
#NOTES:
     dance-single:
     Konami:
     Challenge:
     15:
     0.785,1.000,0.555,0.232,0.068:
1000
0100
0010
0001
,
2003
0000
3003
00M0
;
`

const SAMPLE_SSC = `
#VERSION:0.83;
#TITLE:Freedom Dive;
#ARTIST:xi;
#MUSIC:freedom_dive.ogg;
#BPMS:0.000=222.220;

#NOTEDATA:;
#STEPSTYPE:dance-single;
#DIFFICULTY:Hard;
#METER:13;
#NOTES:
1010
0101
0000
1100
;

#NOTEDATA:;
#STEPSTYPE:dance-single;
#DIFFICULTY:Challenge;
#METER:19;
#CREDIT:FourDims;
#NOTES:
1000
0100
0010
0001
2000
3000
;
`

describe('dsh-tool-stepmania simfile & pack inspector', () => {
  it('parses .sm charts, BPM ranges, step counts, and verifies audio files', () => {
    const root = makeTempDir()
    const songDir = join(root, 'DDR Extreme', 'MAX 300')
    mkdirSync(songDir, { recursive: true })
    writeFileSync(join(songDir, 'max300.sm'), SAMPLE_SM)
    writeFileSync(join(songDir, 'max300.ogg'), 'OggS-dummy-audio')
    writeFileSync(join(songDir, 'banner.png'), 'PNG-dummy')

    const song = inspectSimfile(join(songDir, 'max300.sm'))
    expect(song.format).toBe('sm')
    expect(song.title).toBe('MAX 300')
    expect(song.artist).toBe('OMEGA')
    expect(song.musicExists).toBe(true)
    expect(song.bannerExists).toBe(true)
    expect(song.backgroundExists).toBe(false)
    expect(song.bpmMin).toBe(300)
    expect(song.bpmMax).toBe(300)
    expect(song.charts).toHaveLength(1)
    expect(song.charts[0]).toMatchObject({
      stepsType: 'dance-single',
      difficulty: 'Challenge',
      meter: 15,
      tapSteps: 4,
      holdsOrRolls: 1,
      mines: 1,
    })
    expect(song.issues).toHaveLength(0)
  })

  it('parses .ssc multi-chart NOTEDATA blocks and produces <=2048B Arkiv payload.x', () => {
    const root = makeTempDir()
    const packDir = join(root, 'Stamina Masters Vol 4')
    const song1 = join(packDir, 'Freedom Dive')
    const song2 = join(packDir, 'MAX 300')
    mkdirSync(song1, { recursive: true })
    mkdirSync(song2, { recursive: true })
    writeFileSync(join(song1, 'fd.ssc'), SAMPLE_SSC)
    writeFileSync(join(song1, 'freedom_dive.ogg'), 'OggS-dummy')
    writeFileSync(join(song2, 'max300.sm'), SAMPLE_SM)
    writeFileSync(join(song2, 'max300.ogg'), 'OggS-dummy')

    const pack = inspectStepmaniaDirectory(packDir)
    expect(pack.valid).toBe(true)
    expect(pack.songCount).toBe(2)
    expect(pack.totalCharts).toBe(3)
    expect(pack.bpmRange).toEqual([222.22, 300])
    expect(pack.canonicalFilename).toBe('stamina_masters_vol_4+2_songs+dance_single.smpack.zip')
    expect(Buffer.byteLength(JSON.stringify(pack.arkivExtraPayload), 'utf8')).toBeLessThanOrEqual(2048)
    expect(pack.arkivExtraPayload['schema']).toBe('haven.stepmania.v1')
  })

  it('flags missing audio tracks as invalid before sealing', () => {
    const root = makeTempDir()
    const songDir = join(root, 'Broken Pack', 'Silent Song')
    mkdirSync(songDir, { recursive: true })
    writeFileSync(join(songDir, 'silent.sm'), SAMPLE_SM)

    const pack = inspectStepmaniaDirectory(join(root, 'Broken Pack'))
    expect(pack.valid).toBe(false)
    expect(pack.issues.some(i => i.includes('Missing playable audio track'))).toBe(true)
  })

  it('normalizes BPM pairs and Haven filename slugs deterministically', () => {
    expect(parseBpmRange('0.000=128.000,64.000=256.500')).toEqual([128, 256.5])
    expect(toHavenFieldSlug('In The Groove 2 (Official)!')).toBe('in_the_groove_2_official')
  })
})
