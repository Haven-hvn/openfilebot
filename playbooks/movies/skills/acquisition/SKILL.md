---
name: acquisition
description: Feature film acquisition via Prowlarr movie indexers + qBittorrent
---

# Cinema Acquisition

1. Query `prowlarr_search` for `<Title> <Year>` (prefer well-seeded 1080p H.264/x264 or Web-DL releases).
2. Start `download_file` and let the host completion wake resume the pipeline (never busy-poll).
3. Select the main feature file (ignore `Sample/` or `.nfo` clutter) and pass it to `skills/video-packaging`.
