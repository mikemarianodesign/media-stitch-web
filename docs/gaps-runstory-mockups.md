# Media Stitch Web — gaps found while mocking up RunStory's Activities page (Dec 14 2026)

1. **No vector path / polyline layer.** Routes had to be decoded to SVG files outside the app and imported. A `path` layer (points or SVG `d`, stroke, cap/join, trim for draw-in) would cover routes, charts, icons and underlines.
2. **Agent setup: the MCP server wasn't registered in Claude Code** (README's `claude mcp add ... media-stitch-web http://localhost:47614/mcp` had never been run; the old `media-stitch` entry points at :47613, the Mac app). Had to write a throwaway JSON-RPC client. Consider a `doctor`/`npm run connect` that registers it, or a health line in the browser when no agent has connected.
3. **Can't reuse media from another file.** The Run Story logos live in the Brand file; importing them meant digging the SVG paths out of the iCloud workspace folder. An `import {from: "Run Story/Brand", media|layer}` would fix it.
4. **No icon set.** Google Fonts search has no icon fonts (Material Symbols isn't available — it falls back to Inter), and there's no built-in icon library. App mockups need search, refresh, chevrons, settings, play… Had to hand-write SVGs. Material Symbols (or SF-like line icons) as a layer type or font would fix it.
5. **Board sizes are limited to 4 presets.** No device sizes (iPhone 17 Pro Max is 1320×2868, 19.5:9), so a real screenshot can't fill a board; phones had to be framed on a 9:16 board. Allow a custom size or device presets.
6. **`add text` with `x`/`y` + `fit:"width"` keeps a default 864×200 box and centers the words vertically in it**, so `y` isn't the top of the text (everything landed ~50pt low, and white labels fell off their buttons). Expected: fit:"width" shrinks the box to the words, or `y` means the first line's top. Workaround: always pass a full `frame` with `fit:"height"`.
7. **No device frame.** Phone-screen mockups need a rounded screen, a Dynamic Island, a status bar and a home indicator; all were drawn by hand from rectangles. A "device" frame (iPhone / Pixel / iPad, with an optional status bar) would make app mockups and store screenshots much faster.

Smaller notes:
- `move_file` and `open_file` take `name`, not `file`; the error only says "expected string at name".
- `crop` on a picture whose box has a different aspect ratio fills the box and cuts the picture, which isn't obvious from the prop's description.
8. **Layer names aren't scoped to a board, and `in:` picks a same-named frame on another board without a warning.** Building board C with a frame named "Story thumb" (as on board A) put C's picture into A's frame; C showed an empty box. It should prefer the board being edited, or refuse an ambiguous name.
