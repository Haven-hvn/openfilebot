---
name: flight-check
description: Run a secret-free readiness check ("Flight Check") covering Model, Indexers, Wallets, and Pairing, and report plain-English status with next actions.
---

# Flight Check (Readiness & Failure Surfacing)

Use this skill whenever the user asks *"Am I ready?"*, *"Run Flight Check"*, *"Why isn't something working?"*, or reports missing results, pairing errors, or model errors.

## Steps

1. Run the container's read-only, secret-free readiness check:
   ```sh
   node /opt/agent/flight-check.mjs --markdown
   ```
   (Use `--json` if you need structured fields.)
2. Present the exact four checks plainly to the user:
   - **Model** — whether the configured model is ready or has logged `model-unavailable` errors.
   - **Indexers** — how many indexers are enabled, whether any public defaults hit Cloudflare blocks, and whether private/keyed trackers are connected.
   - **Wallets** — public Treasury Inbox and domain addresses (testnet only; never print private keys, mnemonics, or API tokens).
   - **Pairing** — whether `OMB_PUBLIC_URL` is LAN/public or loopback-only, and whether recent pairing attempts failed.
3. For any `WARN` or `ERROR` item, give the exact next action reported by Flight Check (for example, triggering `indexer-onboarding` if 0 keyed trackers are connected, or reminding the user to pass `-e OMB_PUBLIC_URL=http://<lan-ip>:8799`).
4. Never inspect or paste contents of `/data/keys/*.key`, `/data/keys/master.mnemonic`, `/data/keys/model.env`, or `/data/keys/prowlarr.key`.
