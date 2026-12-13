# Harold — OpenMausBot Playbook

Harold as a distributable playbook: bot definition (`bot.md`), avatar
(`avatars/harold-main.webp`, converted from the source artwork at
ibb.co/BH4kpq7J), and versioned skills (`skills/*/SKILL.md`).

The playbook is configuration only — no executable code. The runtime
(DSH + 15 web3 plugins, Prowlarr/qBittorrent, ffmpeg/mutagen/yt-dlp)
ships in the `havencto/openfilebot-mausbot` Docker image, which bakes
this folder in at `/opt/playbooks/harold`.

## Install

```bash
wslc pull havencto/openfilebot-mausbot:latest
wslc run -d --name haven-mausbot <flags per docker/README.md> havencto/openfilebot-mausbot:latest
```

Harold is not silently auto-created. Create a bot named **Harold**,
select the Haven Web3 (dsh) engine, and upload the avatar; the focused
standing instructions are then applied automatically by the bot-focus
service. If/when `openmausbot playbook apply` exists:

```bash
docker exec haven-mausbot openmausbot playbook apply /opt/playbooks/harold --yes
```

User edits after install persist in `/data/openmausbot/` and are never
overwritten by the playbook or the bot-focus service.

## Layout

- `bot.md` — bot definition (frontmatter + mission). Standing
  instructions are kept in sync with `HAVEN_AGENT_SOUL` in
  `docker/mausbot/bot-focus-core.mjs` (the runtime source of truth).
- `avatars/harold-main.webp` — primary avatar (≤64 KB, square).
- `skills/` — release-gating, chaptering, acquisition, wallet-ops.
- `playbooks/sealed-release.md` — end-to-end sealed-release workflow.

## Publishing

Deferred: catalog submission (`openmausbot-teams`) is optional and
should only happen once the in-image flow is proven.
