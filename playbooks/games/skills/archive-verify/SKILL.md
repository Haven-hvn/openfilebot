---
name: archive-verify
description: Game archive integrity testing, No-Intro/Redump CRC32+SHA256 fingerprinting, and MANIFEST.json packaging
---

# Game Archive Verification & Packaging

1. Test source archive integrity (`unzip -t`, `7z t`, or `python3 -m zipfile -t`).
2. Compute `sha256` and `crc32` (`zlib.crc32(data) & 0xffffffff`) for every ROM/build file.
3. Generate `MANIFEST.json` and package into `{platform}+{game_slug}+{version_or_year}.zip`.
4. Embed compact provenance (`platform`, `crc32`, `sha256Rom`, `version`) into Arkiv `payload.x` (<= 2048 B).
