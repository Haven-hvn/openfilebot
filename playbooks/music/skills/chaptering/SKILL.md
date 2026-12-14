---
name: chaptering
description: FLAC-to-MP3 conversion with embedded artwork and ID3 chapters (ffmpeg + mutagen)
---

# Chaptering

The image ships `ffmpeg` and `python3-mutagen`. Pipeline:

1. Decode FLAC → WAV/PCM with ffmpeg (quote all paths).
2. Encode chaptered MP3 with ffmpeg, embedding album artwork.
3. ffmpeg cannot write ID3 CHAP/CTOC frames into MP3 — write the chapter
   table with python3-mutagen afterwards.

## Rules

- Mutagen CHAP `element_id`s must start at **1**, not 0; ranges are
  contiguous and must cover the whole track/album duration.
- Embed front-cover artwork so players that ignore chapters still show art.
- Verify the result: re-read tags with mutagen and confirm every chapter
  title/time survived, then hand the MP3 to `skills/release-gating`.
