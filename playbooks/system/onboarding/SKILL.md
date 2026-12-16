---
name: indexer-onboarding
description: Connect private or keyed Prowlarr indexers and maintain /data/keys/indexers.json.
---

# Indexer Onboarding

Use when the user wants to connect a tracker/indexer, configure Prowlarr, or fix empty search results.

## Rules
- **Never** print or repeat API keys, passkeys, cookies, or passwords in chat or logs.
- **Keep secrets out of `/data/keys/indexers.json`**: store only metadata (`name`, `definition`, `domains`, `priority`, `enable`, `keyFile`). Secrets live in `0600` files under `/data/keys/` (plain `.key` or JSON field map like `{"apikey":"..."}`).
- **Stay neutral**: never assume specific tracker names; ask the user.

## Steps
1. **Inventory**: Check `/data/keys/indexers.json` and `GET http://127.0.0.1:9696/api/v1/indexer` (`X-Api-Key` from `/data/keys/prowlarr.key`). List enabled indexer names/domains only.
2. **Interview**: Ask which Prowlarr definition name to add, which domain(s) it serves (`music`, `movies`, `tv`, `games`, `stepmania`), and what credential fields it needs.
3. **Credential intake**: Write the secret to `/data/keys/<slug>.key` (`chmod 600`, `chown maus:maus` if root). Remind the user they can clear the chat message once verified.
4. **Update manifest**: Edit `/data/keys/indexers.json` (`0644`):
```json
{"version":1,"indexers":[{"name":"MyIndexer","definition":"def-name","domains":["music"],"priority":15,"enable":true,"keyFile":"/data/keys/myindexer.key"}]}
```
   Keyed indexers default to `priority: 15` (public = `25`). Never put raw secrets in `indexers.json`.
5. **Provision & verify**: Run `PROWLARR_API_KEY="$(cat /data/keys/prowlarr.key)" node /opt/agent/setup-indexers.mjs`, verify it appears enabled in `GET /api/v1/indexer` with a test search, and report cleanly without secrets.
