---
name: acquisition
description: Album acquisition workflow via Prowlarr indexers + qBittorrent (both shipped in the image)
---

# Acquisition

1. Search indexers through Prowlarr (configured in the container's
   `/data` state; credentials live there, never in this playbook).
2. Send the chosen release to qBittorrent-nox; wait for completion.
3. Verify the download: expected track count, FLAC integrity, artwork present.
4. Convert per `skills/chaptering`, then seal per `skills/release-gating`.

Never commit indexer credentials, wallet keys, or download paths containing
secrets to this repo — they belong in the container's `/data` volume only.
