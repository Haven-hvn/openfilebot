---
name: simfile-verify
description: StepMania .sm/.ssc chart validation and deterministic .smpack.zip packaging via dsh-tool-stepmania
---

# Simfile & Pack Verification

1. Extract the raw archive into `/data/domains/stepmania/work/<job>/`.
2. Call `stepmania_inspect_pack` to verify `.sm`/`.ssc` headers, `#BPMS`, chart step counts, and `.ogg`/`.mp3` audio presence.
3. Call `stepmania_package_pack` to build `{pack}+{scope}+{mode}.smpack.zip` and obtain `sha256Plaintext` + `arkivPayloadX`.
4. Never hand-edit `arkivPayloadX` — pass it straight into `arkiv_create_entity`'s `payload.x`.
