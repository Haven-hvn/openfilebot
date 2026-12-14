# Harold — OpenMausBot Playbook

Harold as a distributable playbook: bot definition (`bot.md`), avatar
(`avatars/harold-main.webp`, converted from the source artwork at
ibb.co/BH4kpq7J), and versioned skills (`skills/*/SKILL.md`).

The playbook is configuration only — no executable code. The runtime
(DSH + 15 web3 plugins, Prowlarr/qBittorrent, ffmpeg/mutagen/yt-dlp)
ships in the `havencto/openfilebot-mausbot` Docker image, which bakes
this folder in at `/opt/playbooks/harold`.

## Install

There is exactly one install path: boot the image. On startup the
`bot-focus` service (supervisord program `mausbot-bot-focus`) reads
`/opt/playbooks/harold/bot.md` — this folder's `bot.md` — and applies it:

- no Harold bot → create it (`POST /api/bots`), upload
  `avatars/harold-main.webp` (`POST /api/attachments` → `avatarUrl`), PATCH
  the soul + `toolScope` deny list, POST each skill
  (`POST /api/bots/{id}/skill-template`);
- Harold exists but unfocused → same PATCH + skills, once;
- Harold focused but iconless (and no icon ever linked by bot-focus, per
  the `.harold-avatar-url` stamp) → upload and link just the avatar;
- Harold already complete → untouched (Settings edits persist; a cleared
  icon stays cleared once one was linked).

```bash
wslc pull havencto/openfilebot-mausbot:latest
wslc run -d --name haven-mausbot <flags per docker/README.md> havencto/openfilebot-mausbot:latest
# Harold appears in the GUI bots list on first boot.
```

No manual bot creation, avatar upload, or `openmausbot playbook apply`
step — those paths do not exist.

## Layout

- `bot.md` — bot definition (frontmatter + mission). Its `instructions`
  block is the **only** copy of Harold's standing instructions;
  `bot-focus` parses it at boot. Edit it here and nowhere else.
- `avatars/harold-main.webp` — primary avatar (≤64 KB, square). Zoomed
  head crop of the source artwork; regenerate from any 512×512 render:
  `ffmpeg -i face.png -vf "crop=330:330:95:55,scale=512:512:flags=lanczos" -quality 85 avatars/harold-main.webp`
- `skills/` — release-gating, chaptering, acquisition, wallet-ops.
- `playbooks/sealed-release.md` — end-to-end sealed-release workflow.

## Publishing

Deferred: catalog submission (`openmausbot-teams`) is optional and
should only happen once the in-image flow is proven.
