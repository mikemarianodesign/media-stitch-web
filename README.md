# Media Stitch Web

A local tool for animated social posts and short video ads, made to be driven by an AI agent. You describe the post; the agent builds it while you watch in a browser tab; it exports an MP4. Your files stay in a folder on your computer.

**This is a prototype.**

## Run it

Needs [Node](https://nodejs.org) 22.18 or later, and Chrome or Edge.

```bash
npm install
npm start
```

That opens the page. Leave the tab open, since it does all the drawing, and connect your agent:

```bash
claude mcp add --transport http media-stitch-web http://localhost:47614/mcp
```

Then ask for something: "Make a 9:16 ad for my app from the recording in ~/Movies."

In Claude Code you can add the plugin instead, which connects it and adds a `reel` skill. Start `claude` in this folder and run these two:

```
/plugin marketplace add ./
/plugin install media-stitch-web@media-stitch-web
```

## It knows how to make a reel

The know-how comes with the tools, so it works with any agent that speaks MCP:

- **`guide`** has how to plan a reel, how to make it move, and how to judge it. The pages are in `src/server/guide`; edit them to change how your videos come out.
- **`critique`** watches an export and hands the agent contact sheets, phone-size frames, the frames round each cut, and measurements: empty frames, still stretches, how long the end card holds, loudness. The agent scores it and fixes the worst three problems. It works on any video on your computer, so ask it to critique one you already have.

## Edit by hand

You and the agent work on the same file. Every change, yours or its, is one undo step.

- **Zoom:** pinch, or hold ⌘ (Ctrl) and scroll. Scroll with two fingers to pan, hold Space and drag, or drag with the middle button.
- **Layers:** on the left, the front one first. Drag to reorder, double-click to rename, and ⇧ or ⌘ to pick several. Layers not on screen at the playhead are dimmed. ⌘\ hides the panel.
- **Panels:** drag the line between two panels to resize them, or the one beside the timeline's names. Double-click it to put it back.
- **Properties:** drag a field's icon or letter sideways to change its number; ⇧ goes ten times faster. The diamond beside a value adds a keyframe.
- **Canvas:** click to select, drag to move, pull a handle to resize or the knob to rotate. Double-click text to retype it, or a picture or video to crop it. Drop pictures, video and sound straight in. Hold ⌘ (Ctrl) while dragging to turn snapping off, and ⇧ to keep straight lines, proportions or 15° steps.
- **Timeline:** drag a bar to move a layer in time, its ends to trim it, a diamond to move a keyframe, and a name to reorder. Double-click a name to change it.
- **Animating:** turn on **Animate**, move the playhead, and change something: that becomes a keyframe. Or click the diamond beside a property. With Animate off, changing something animated moves its whole animation.
- **Lock** a backdrop so you stop picking it up by accident.

| Key | |
|---|---|
| Space | Tap to play or pause; hold and drag to pan |
| , and . | Back or forward a frame |
| T, R, O | Add text, a rectangle, an ellipse |
| Arrows | Nudge; with ⇧, by 10 |
| S, F | Split at the playhead, freeze the video frame for a second |
| C | Crop |
| ⌘+ and ⌘− | Zoom in, out |
| ⌘0, ⇧1, ⇧2 | Zoom to 100%, fit the board, fit the selection |
| ⌘D, Delete | Duplicate, delete |
| ⌘] and ⌘[ | Forward, backward |
| ⌘Z, ⇧⌘Z | Undo, redo |

## Files

Files live in `~/Media Stitch Web`, each a folder with a `project.json` and its `media/`, so they work in Git. `npm start -- <folder>` uses another place. Put `.ttf` or `.otf` files in its `fonts/` folder to use them, by file name.

## How it fits together

| | |
|---|---|
| `src/core` | The document, keyframes and edits. Pure, no browser; covered by `npm test`. An agent's edits and yours are the same commands (`edits.ts`). |
| `src/render/skia.ts` | **The only thing that draws.** Canvas, screenshots and MP4 all call it, so they cannot disagree. |
| `src/web` | The page: editor, timeline, decoding, MP4 encoding (WebCodecs, through Mediabunny). |
| `src/server` | Files on disk, the MCP tools and the guide. |
| `skills` | The Claude Code skill. It only points at the guide. |

The server listens on 127.0.0.1 only and refuses requests from other web pages. It does not ask before letting an agent on your computer connect.

Icons are [Material Symbols](https://fonts.google.com/icons) by Google, under the Apache License 2.0 (`src/web/icons/LICENSE`).

## Not here yet

Frames and auto layout, a brand library, linked boards, chroma key, PNG export, emoji (no emoji font), and other browsers.

## License

[MIT](LICENSE). The icons have their own: see above.
