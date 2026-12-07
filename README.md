# Media Stitch Web

A local tool for animated social posts and short video ads, made to be driven by an AI agent. You describe the post; the agent builds it while you watch in a browser tab; it exports an MP4. Your files stay in a folder on your computer.

**This is a prototype.** It tests one question: can an agent make a decent ten-second ad here? You can play, scrub, undo and export, but there are no editing controls yet.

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

Files live in `~/Media Stitch Web`, each a folder with a `project.json` and its `media/`, so they work in Git. `npm start -- <folder>` uses another place. Put `.ttf` or `.otf` files in its `fonts/` folder to use them, by file name.

## How it fits together

| | |
|---|---|
| `src/core` | The document, keyframes and edits. Pure, no browser; covered by `npm test`. |
| `src/render/skia.ts` | **The only thing that draws.** Canvas, screenshots and MP4 all call it, so they cannot disagree. |
| `src/web` | The page: preview, timeline, decoding, MP4 encoding (WebCodecs, through Mediabunny). |
| `src/server` | Files on disk and the MCP tools. |

The server listens on 127.0.0.1 only and refuses requests from other web pages. It does not ask before letting an agent on your computer connect.

## Not here yet

Editing by hand, frames and auto layout, a brand library, linked boards, crops, chroma key, PNG export, emoji (no emoji font), and other browsers.
