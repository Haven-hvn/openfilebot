---
name: indexer-onboarding
description: Conversational onboarding for connecting private or keyed Prowlarr indexers and maintaining the declarative /data/keys/indexers.json manifest.
---

# Indexer Onboarding

Use this skill when the user asks to connect a tracker/indexer, configure Prowlarr, or troubleshoot empty search results from a specialist bot.

## Principles
- **Never** print, echo, or repeat API keys, passkeys, cookies, or passwords in chat or logs.
- **Keep secrets out of the manifest**: `/data/keys/indexers.json` holds only non-secret metadata (`name`, `definition`, `domains`, `priority`, `enable`, `keyFile`). Actual credentials live in `0600` files under `/data/keys/` (either a plain single-line `.key` file or a JSON object mapping field names like `{"apikey": "..."}`).
- **Stay neutral**: do not assume or hardcode specific private tracker names. Ask the user which indexer(s) and domain(s) they want to connect.

## Workflow

### 1. Inventory
Inspect what is currently configured:
- Check `/data/keys/indexers.json` (if present) and query Prowlarr `GET http://127.0.0.1:9696/api/v1/indexer` using the key from `/data/keys/prowlarr.key` (`X-Api-Key` header).
- Report which indexers are currently enabled (names and domains only — never credentials).

### 2. Interview
Ask the user concisely:
- Which indexer (Prowlarr definition name) they want to add.
- Which specialist domain(s) it serves (`music`, `movies`, `tv`, `games`, `stepmania`).
- Whether it requires an API key, cookie, or other credential fields.

### 3. Secure Credential Intake
- Ask the user to provide the credential (or place it in `/data/keys/<slug>.key` with mode `0600`).
- Write the secret to `/data/keys/<slug>.key` with `chmod 600` and `chown maus:maus` (if running as root).
- Immediately remind the user they can clear/purge the chat message containing the pasted secret once verified.

### 4. Update Declarative Manifest
Add or update the entry in `/data/keys/indexers.json` (mode `0644`):
```json
{
  "version": 1,
  "indexers": [
    {
      "name": "MyIndexer",
      "definition": "indexer-definition-name",
      "domains": ["music"],
      "priority": 15,
      "enable": true,
      "keyFile": "/data/keys/myindexer.key"
    }
  ]
}
```
- Keyed/private indexers default to `priority: 15` (higher precedence than public indexers at `25`).
- Never place raw secrets inside `indexers.json`.

### 5. Provision & Verify
- Run `PROWLARR_API_KEY="$(cat /data/keys/prowlarr.key)" node /opt/agent/setup-indexers.mjs` so the indexer is provisioned idempotently into Prowlarr (and will survive future container recreations automatically).
- Verify the indexer appears enabled in `GET /api/v1/indexer` and confirm a basic test search works.
- Report the result cleanly without printing any secret values.
