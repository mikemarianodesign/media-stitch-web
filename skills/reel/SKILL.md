---
name: reel
description: Make, edit or critique a reel, ad, promo, launch video or animated social post (9:16, 4:5, 1:1, 16:9) with Media Stitch Web, and export it as an MP4. Use for "make a reel / ad / launch video for my app", to improve an existing one, or to score a finished video.
---

# Reels with Media Stitch Web

Everything is in the media-stitch-web MCP tools; this only starts you off.

1. If those tools are missing or refuse to connect, the app is not running. It starts with `npm start` in its own folder, and its tab at http://localhost:47614 has to stay open in Chrome or Edge. Once it is up, the person may need to reconnect the server with `/mcp`.
2. To make or change a video, call `guide` with topic `reel`, follow it, and read topic `motion` before building.
3. After every export, or to judge a video they already have, call `critique` and then `guide` with topic `critique`. Show the scores and the worst three problems along with the file.
