---
name: release-gating
description: Sealing game bundles under Haven AOL and cataloging haven.game.full on Arkiv
---

# Game Vault Release Gating

1. Seal `{platform}+{game_slug}+{version_or_year}.zip` with `aol_seal` (threshold > 0).
2. Pin sealed bytes via `synapse_pin` and copy exact CommP `piece` CID.
3. Catalog via `arkiv_create_entity` with `grp: "haven.game.full"`, `name`, `ct: "application/zip"`, and `payload.x`.
4. Trial-decrypt with `aol_decrypt` and verify SHA-256 against the pre-seal `.zip` before announcing.
