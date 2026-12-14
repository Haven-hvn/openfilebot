---
name: release-gating
description: Sealing feature films under Haven AOL gates and haven.video.full Arkiv entities
---

# Cinema Release Gating

1. Seal the verified `.mp4` with `aol_seal` (`v3` Cinema DataDAO epoch or `v1` feature premiere; threshold > 0).
2. Pin sealed bytes with `synapse_pin` and record exact CommP `piece` CID.
3. Publish `arkiv_create_entity` with `grp: "haven.video.full"`, `mime: 1`, `dur_s`, and `piece`.
4. Trial-decrypt with `aol_decrypt` and verify exact byte count match before announcing.
