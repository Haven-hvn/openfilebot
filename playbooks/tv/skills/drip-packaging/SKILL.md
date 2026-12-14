---
name: drip-packaging
description: Episodic SxxExx normalization and atomic Arkiv v4 drip series+part batching
---

# Episodic & Drip Packaging (TV)

1. Normalize each episode to `{series_slug}+s{ss}e{ee}+{year}.mp4` with `-movflags +faststart` and record `dur_s` via `ffprobe`.
2. For `v4` season drips, verify each episode's `marketCapTarget` rung is strictly ascending and strictly below the Bond curve ceiling.
3. Seal (`aol_seal`) and pin (`synapse_pin`) each episode, then submit `haven.video.drip.series` + all `haven.video.drip.part` entries in a single `arkiv_create_entities` transaction.
