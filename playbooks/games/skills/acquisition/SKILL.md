---
name: acquisition
description: Video game ROM, mod, and archive acquisition via Prowlarr + qBittorrent
---

# Game Vault Acquisition

1. Search Prowlarr (`1000` Console / `4000` PC) for the target title and platform.
2. Fetch with `download_file` and resume on host completion wake.
3. Pass downloaded archives to `skills/archive-verify` before sealing.
