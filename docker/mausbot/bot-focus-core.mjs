#!/usr/bin/env node
/**
 * bot-focus-core.mjs — THE single path that installs Harold.
 *
 * Pure module: importing it runs nothing. The executable entry point is
 * bot-focus.mjs (supervisord program `mausbot-bot-focus`, once per boot).
 *
 * Source of truth: the Harold playbook at /opt/playbooks/harold/bot.md in
 * the image (repo: playbooks/harold/bot.md). Everything — bot name,
 * standing instructions (`soul`), avatar file, skill list — is parsed from
 * that one file (and the SKILL.md files it names). There is no second copy
 * of the soul anywhere and no manual install step:
 *
 *   1. If no bot named Harold exists, create it (POST /api/bots), upload
 *      the playbook avatar (POST /api/attachments), PATCH soul + avatarUrl
 *      + toolScope deny list, and POST each playbook skill
 *      (POST /api/bots/{id}/skill-template).
 *   2. If Harold exists but is unfocused (no soul / missing deny list),
 *      apply the same PATCH once and install the playbook skills.
 *   3. If Harold is focused but has no icon and none was ever linked by
 *      this module (stamp `$OMB_DATA_DIR/.harold-avatar-url`), upload and
 *      PATCH just the avatarUrl. A cleared icon is a user edit and stays
 *      cleared once the stamp records a prior link.
 *   4. If Harold is already complete, leave it untouched — user edits in
 *      Settings persist across restarts and image upgrades.
 *
 * Disable with OMB_BOT_FOCUS_OFF=1.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.OMB_DATA_DIR || '/data/openmausbot';
const PORT = Number(process.env.OMB_PORT || 8799);
const API = `http://127.0.0.1:${PORT}`;
const OFF = String(process.env.OMB_BOT_FOCUS_OFF || '').trim() === '1';

// Exact agent-tool names to deny. Wildcards are not accepted by the server.
// The deepseekAgent (dsh) engine cannot apply native:* tool selection and hard-fails
// the turn, so only mcp:* denies are used; MausBot app tools stay visible and the
// playbook soul steers Harold away from them.
export const HAVEN_AGENT_TOOL_DENY = [
  'mcp:agents:*', 'mcp:browser_agent:*', 'mcp:agent_browser:*',
];

const MAX_WAIT_MS = 180_000;
const POLL_MS = 2_000;
const REPATCH_WINDOW_MS = 15 * 60 * 1000;
const REPATCH_MS = 15_000;
// Avatar URLs must point at this app's attachment store (OpenMausBot rule).
const AVATAR_URL_PATTERN = /^\/api\/attachments\/[A-Za-z0-9-]+\.(?:png|jpg|gif|webp)$/;

const log = (...args) => console.log('bot-focus:', ...args);

/**
 * Parse the playbook bot.md: top-level name, the agents[0] instructions
 * block scalar (the soul), avatar path, and skill names. Pure.
 */
export function parsePlaybook(md) {
  const lines = String(md).split('\n');
  const name = lines.find(l => l.startsWith('name:'))?.slice('name:'.length).trim();
  if (!name) throw new Error('playbook bot.md: no top-level name:');

  let soul = '';
  const insIdx = lines.findIndex(l => /^\s*instructions:\s*\|\s*$/.test(l));
  if (insIdx >= 0) {
    const indent = lines[insIdx].match(/^\s*/)[0].length;
    const body = [];
    let base = null;
    for (let i = insIdx + 1; i < lines.length; i++) {
      const l = lines[i];
      if (l.trim() === '') { body.push(''); continue; }
      const ind = l.match(/^\s*/)[0].length;
      if (ind <= indent) break;
      if (base === null) base = ind;
      body.push(l.slice(base));
    }
    soul = body.join('\n').trim();
  }
  if (!soul) throw new Error('playbook bot.md: no instructions block (soul)');

  const avatar = /avatar:\s*(\S+)/.exec(md)?.[1] || null;

  const skills = [];
  const skIdx = lines.findIndex(l => /^\s*skills:\s*$/.test(l));
  if (skIdx >= 0) {
    for (let i = skIdx + 1; i < lines.length; i++) {
      const m = /^\s+-\s*(\S+)\s*$/.exec(lines[i]);
      if (!m) break;
      skills.push(m[1]);
    }
  }
  return { name, soul, avatar, skills };
}

function parseSkillMd(md) {
  const parts = String(md).split(/^---\s*$/m).filter(p => p.trim() !== '');
  const fm = parts[0] || '';
  const description = /^description:\s*(.+)$/m.exec(fm)?.[1]?.trim() || '';
  const text = (parts[1] || '').trim();
  return { description, text };
}

/** Load the one playbook: $HAROLD_BOT_MD, else the baked-in image copy, else the repo copy (dev/tests). */
export function loadPlaybook() {
  const candidates = [
    process.env.HAROLD_BOT_MD,
    '/opt/playbooks/harold/bot.md',
    fileURLToPath(new URL('../../playbooks/harold/bot.md', import.meta.url)),
  ].filter(Boolean);
  const botMdPath = candidates.find(c => existsSync(c));
  if (!botMdPath) throw new Error(`Harold playbook not found (tried: ${candidates.join(', ')})`);
  const dir = dirname(botMdPath);
  const parsed = parsePlaybook(readFileSync(botMdPath, 'utf8'));
  const skills = parsed.skills.map(name => {
    const md = readFileSync(join(dir, 'skills', name, 'SKILL.md'), 'utf8');
    const { description, text } = parseSkillMd(md);
    return { name, description, source: 'harold-playbook', text, enabled: true, warnings: [] };
  });
  return {
    ...parsed,
    avatarFile: parsed.avatar ? join(dir, parsed.avatar) : null,
    skills,
  };
}

async function getHealth() {
  try {
    const r = await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(5_000) });
    return r.ok;
  } catch {
    return false;
  }
}

function readBots() {
  try {
    const parsed = JSON.parse(readFileSync(join(DATA_DIR, 'bots.json'), 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function findHarold(bots, name) {
  return bots.find(b => typeof b?.name === 'string' && b.name.toLowerCase() === name.toLowerCase());
}

/** What the playbook still has to write on an existing Harold, if anything. Pure. */
export function playbookGaps(bot, appliedAvatarUrl) {
  const soulOk = typeof bot?.soul === 'string' && bot.soul.trim().length > 0;
  const scope = bot?.toolScope;
  const denyOk = Array.isArray(scope?.deny) && scope.deny.includes('mcp:agents:*');
  // A cleared icon is a user edit: only fill an empty one this module never wrote.
  const avatarMissing = !bot?.avatarUrl && !appliedAvatarUrl;
  return { soulMissing: !soulOk, denyMissing: !denyOk, avatarMissing };
}

async function apiJson(path, init = {}) {
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

/** Upload the playbook avatar to the attachment store; returns its avatarUrl, or null. */
async function uploadAvatar(playbook) {
  if (!playbook.avatarFile || !existsSync(playbook.avatarFile)) return null;
  const bytes = readFileSync(playbook.avatarFile);
  const r = await fetch(`${API}/api/attachments?uploadId=${randomUUID()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/webp' },
    body: bytes,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`POST /api/attachments -> ${r.status}: ${text.slice(0, 200)}`);
  const { path } = JSON.parse(text);
  const fileName = String(path || '').replaceAll('\\', '/').split('/').pop();
  const avatarUrl = `/api/attachments/${fileName}`;
  if (!AVATAR_URL_PATTERN.test(avatarUrl)) {
    log(`avatar upload returned unusable path ${path}; applying playbook without avatarUrl`);
    return null;
  }
  return avatarUrl;
}

async function applyPlaybook(botId, playbook, avatarUrl) {
  const body = { soul: playbook.soul, toolScope: { deny: HAVEN_AGENT_TOOL_DENY } };
  if (avatarUrl) body.avatarUrl = avatarUrl;
  await apiJson(`/api/bots/${encodeURIComponent(botId)}`, { method: 'PATCH', body: JSON.stringify(body) });
  for (const skill of playbook.skills) {
    await apiJson(`/api/bots/${encodeURIComponent(botId)}/skill-template`, {
      method: 'POST',
      body: JSON.stringify(skill),
    });
  }
}

const AVATAR_STAMP = join(DATA_DIR, '.harold-avatar-url');

function readAppliedAvatar() {
  try {
    return readFileSync(AVATAR_STAMP, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function writeAppliedAvatar(url) {
  try {
    if (url) writeFileSync(AVATAR_STAMP, `${url}\n`);
  } catch (e) {
    log(`could not record avatar stamp (${e.message}); continuing`);
  }
}

export async function main() {
  if (OFF) {
    log('OMB_BOT_FOCUS_OFF=1; skipping');
    return;
  }
  const playbook = loadPlaybook();
  const started = Date.now();
  while (Date.now() - started < MAX_WAIT_MS) {
    if (await getHealth()) break;
    await new Promise(r => setTimeout(r, POLL_MS));
  }
  if (!(await getHealth())) {
    log(`openmausbot not healthy at ${API}/api/health after ${MAX_WAIT_MS} ms; giving up`);
    process.exit(1);
  }
  let appliedAvatar = readAppliedAvatar();
  const repatchUntil = Date.now() + REPATCH_WINDOW_MS;
  for (;;) {
    const harold = findHarold(readBots(), playbook.name);
    if (!harold) {
      let created;
      try {
        created = await apiJson('/api/bots', {
          method: 'POST',
          body: JSON.stringify({ name: playbook.name }),
        });
      } catch (e) {
        log('FAILED to create Harold -', e.message);
        process.exit(1);
      }
      const botId = created?.bot?.id;
      if (!botId) { log('FAILED to create Harold - no bot id in response'); process.exit(1); }
      try {
        const url = await uploadAvatar(playbook);
        await applyPlaybook(botId, playbook, url);
        appliedAvatar = url ?? appliedAvatar;
        writeAppliedAvatar(url);
        log('created bot and applied playbook:', playbook.name, botId);
      } catch (e) {
        log('FAILED to apply playbook to created bot -', e.message);
        process.exit(1);
      }
      // Fall through: next read should find Harold focused.
    } else {
      const gaps = playbookGaps(harold, appliedAvatar);
      if (gaps.soulMissing || gaps.denyMissing) {
        try {
          const url = await uploadAvatar(playbook);
          await applyPlaybook(harold.id, playbook, url);
          appliedAvatar = url ?? appliedAvatar;
          writeAppliedAvatar(url);
          log('applied playbook to bot', harold.name || harold.id);
        } catch (e) {
          log('FAILED to apply playbook to', harold?.name || harold?.id, '-', e.message);
          process.exit(1);
        }
      } else if (gaps.avatarMissing && playbook.avatarFile && existsSync(playbook.avatarFile)) {
        try {
          const url = await uploadAvatar(playbook);
          if (!url) {
            log('playbook has no usable avatar; leaving icon untouched');
            return;
          }
          await apiJson(`/api/bots/${encodeURIComponent(harold.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ avatarUrl: url }),
          });
          appliedAvatar = url;
          writeAppliedAvatar(url);
          log('linked playbook avatar to bot', harold.name || harold.id);
        } catch (e) {
          log('FAILED to link avatar to', harold?.name || harold?.id, '-', e.message);
          process.exit(1);
        }
      } else {
        log('bot', harold.name || harold.id, 'already matches the playbook; leaving untouched');
        return;
      }
    }
    if (Date.now() > repatchUntil) return;
    await new Promise(r => setTimeout(r, REPATCH_MS));
  }
}

// No top-level execution: this module is imported by unit tests and the
// Docker build's import gate. The entry point is bot-focus.mjs.
