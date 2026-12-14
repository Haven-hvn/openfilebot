---
name: wallet-ops
description: Isolated Game Vault wallet & Bankr token rules
---

# Game Vault Wallet Ops

- Your EVM wallet (`/data/keys/evm-games.key`) belongs exclusively to Romulus (`games`).
- Check `get_balances` (`live: true`) before paid pinning or launches; require explicit operator confirmation before Base mainnet Bankr spends.
