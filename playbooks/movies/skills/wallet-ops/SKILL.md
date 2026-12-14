---
name: wallet-ops
description: Isolated cinema wallet & Bankr token rules
---

# Cinema Wallet Ops

- Your EVM wallet (`/data/keys/evm-movies.key`) is isolated exclusively to the Movies domain.
- Check `get_balances` (`live: true`) and `synapse_payment_status` before paid pinning or launches.
- Never print private keys or mnemonics; pause for explicit operator confirmation before Base mainnet Bankr transactions.
