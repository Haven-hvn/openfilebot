---
name: video-packaging
description: Feature film ffprobe validation and lossless MP4 faststart remuxing
---

# Video Packaging (Movies)

1. Run `ffprobe -v error -print_format json -show_format -show_streams <file>` to extract `duration`, video codec, resolution, audio codec, and subtitle tracks.
2. Remux to browser-streamable MP4 with front-loaded `moov` atom:
   `ffmpeg -y -i "<in>" -map 0:v:0 -map 0:a:0 -c:v copy -c:a aac -movflags +faststart "<film_slug>+<year>+<res>.mp4"`
3. Re-probe the output `.mp4` to confirm `dur_s > 0` and exact byte size before sealing.
