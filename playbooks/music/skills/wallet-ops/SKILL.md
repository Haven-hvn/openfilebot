---
name: wallet-ops
description: Wallet/key handling rules for on-chain actions (dsh-wallet, dsh-wallet-ethereum, dsh-storage-synapse)
---

# Wallet Ops

- Keys are managed by the wallet plugins inside the container
  (`/data` state, e.g. via `docker/keys.mjs`); never copy private keys,
  mnemonics, or API tokens into playbook files, chats, or logs.
- State real cost and get confirmation before irreversible or paid actions
  (sealing, pinning, top-ups) — per Harold's standing instructions.
- When reporting balances on testnets (e.g. Sepolia, Filecoin Calibration),
  label them explicitly as testnet tokens (no real-world USD value) and omit
  misleading fiat/USD equivalents.
- Storage actions (Filecoin/Arkiv/IPFS pinning) go through
  `dsh-storage-synapse`; report the resulting CID/entity id to the user.
