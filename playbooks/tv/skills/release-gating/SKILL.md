---
name: release-gating
description: v3 epoch and v4 market-cap drip gating rules for television releases
---

# TV Release Gating

- Use `v3` (30-day epoch) for recurring weekly drops on the standing TV DataDAO token.
- Use `v4` (ascending `marketCapTarget` rungs + Bond `oracleAddress`) for multi-episode unlock campaigns.
- Always run `aol_gate_info` and trial-decrypt (`aol_decrypt`) at least the lead episode before announcing.
