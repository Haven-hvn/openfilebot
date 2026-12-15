---
name: acquisition
description: Album acquisition workflow via Prowlarr indexers + qBittorrent (both shipped in the image)
---

# Acquisition

1. Search indexers through Prowlarr (configured in the container's
   `/data` state; credentials live there, never in this playbook).
2. Pick the best release automatically by **quality and swarm health**
   rather than raw API order: prefer lossless FLAC (CD Log+Cue or WEB) with
   healthy seeders over low-seeder MP3s, and avoid transcoding lossy MP3→MP3
   when a healthy lossless source is available. Do not pause to ask the user
   which release to pick when they asked to acquire or release an album —
   only show a ranked table (with `ref` ID, format/source, size, and seeders)
   if the user explicitly asked to search/browse without downloading.
3. Send the chosen release to qBittorrent-nox; wait for completion.
4. Verify the download: expected track count, FLAC integrity, artwork present.
5. Convert per `skills/chaptering`, then seal per `skills/release-gating`.

Never commit indexer credentials, wallet keys, or download paths containing
secrets to this repo — they belong in the container's `/data` volume only.
