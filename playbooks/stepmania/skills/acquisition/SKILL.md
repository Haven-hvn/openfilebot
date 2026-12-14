---
name: acquisition
description: StepMania & Etterna pack discovery via stepmania_search + download_file
---

# StepMania Pack Acquisition

1. Search EtternaOnline pack catalog first with `stepmania_search` (`query`: pack name or skillset).
2. Pass the chosen `downloadUrl` (or a `prowlarr_search` fallback torrent magnet) to `download_file`.
3. When the download finishes, hand off to `skills/simfile-verify`.
