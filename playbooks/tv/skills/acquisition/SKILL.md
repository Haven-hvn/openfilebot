---
name: acquisition
description: TV episode and season pack acquisition via Prowlarr + qBittorrent
---

# Series Acquisition

1. Search Prowlarr (`5000` TV categories) using `<Series> S01` (season pack) or `<Series> S01E01` (single episode).
2. Fetch with `download_file` and resume on completion wake.
3. Verify episode file list and hand off to `skills/drip-packaging`.
