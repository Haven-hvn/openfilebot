---
name: release-gating
description: Rules for sealing releases under token gates (Haven AOL via dsh-haven-aol)
---

# Release Gating Protocol

Sealing is done by the `dsh-haven-aol` plugin — read its tool descriptions
and `dsh-haven-aol/README.md` before sealing; do not hand-roll the crypto.

- Network: Sepolia Ethereum (`EthSepolia`, chain id 11155111) unless the user says otherwise.
- Token/threshold: taken from the plugin's configured gate. Thresholds are
  raw integer strings in the token's smallest units (e.g. for 6-decimal
  USDC: 0.01 USDC = `"10000"`, 1 USDC = `"1000000"`). Threshold must be > 0 —
  the canister rejects 0; free content ships clear (pin plaintext, catalog fcid).
- Epoch: use the current epoch from the AOL contract at seal time. If a seal
  spans an epoch boundary (midnight UTC), use the earlier epoch.

## Verification steps

Before declaring a release complete:

1. Read the current epoch from the AOL contract.
2. Confirm the seal used that epoch and the configured gate threshold.
3. Trial-decrypt the sealed content.
4. Compare the hash against the original MP3.
5. Only report success if byte-identical.

## Common pitfalls

- Quote paths in ffmpeg concat inputs (unquoted spaces break the run).
- Mutagen CHAP element_ids start at 1, not 0 (see `skills/chaptering`).
- Re-check the epoch if sealing runs across midnight UTC.
