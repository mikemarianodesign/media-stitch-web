<h1 align="center">Media Stitch Web</h1>

<p align="center"><b>Describe a video. Watch your AI agent build it. Export an MP4.</b></p>

<p align="center">A free, open source editor for reels, ads, carousels and animated posts that runs on your own computer.</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#what-to-ask-for">What to ask for</a> ·
  <a href="#edit-it-yourself">Edit it yourself</a> ·
  <a href="#your-files">Your files</a> ·
  <a href="#questions">Questions</a>
</p>

[![An animated tour of Media Stitch Web: describe a post, pick an idea and an agent builds it, then background removal, recoloring, green screen, blur, filters, fonts, 3D, music, sizes, carousels and the editor](docs/showcase.webp)](docs/showcase.mp4)

<p align="center"><i>An AI agent made this video with Media Stitch Web. <a href="docs/showcase.mp4">Watch it with sound</a>, or <a href="#take-them-apart">take it apart</a>: it comes with the app.</i></p>

- **Your agent does the work.** It makes layers, animates them, looks at the result and fixes what's wrong.
- **You can step in any time.** It's a real editor with layers, a timeline and keyframes. You and the agent work on the same file, and everything can be undone.
- **It shows you ideas first.** Ask for a video and your agent puts three in front of you. Click the one you like, or say what you'd like instead.
- **It knows what good looks like.** A guide to pacing, motion and layout is built in, and it critiques its own exports.
- **It's yours.** No account, no upload, no watermark. Your videos are folders on your computer.

> [!NOTE]
> This is an early version. Expect rough edges, and please [report them](https://github.com/mikemarianodesign/media-stitch-web/issues).

## Features

**AI agents**

- Works with Claude Code, Cursor, VS Code or any agent that can use MCP tools
- The agent makes layers, animates them, and looks at screenshots of its work
- Shows you three ideas to choose from before it builds
- A built-in guide to pacing, motion and layout, which you can edit
- Critiques any finished video: readability, pacing, transitions, empty frames, loudness
- Makes its own music and sound effects, free to use
- Evens out the sound of every MP4 to -14 LUFS, the usual level for social apps
- Each change it makes is one undo step

**Pictures and video**

- Remove a photo's background
- Have a picture made for a shot you have no art for (a product photo, a prop, a backdrop), with ChatGPT or an OpenAI API key: set it up in Settings › Pictures
- Take out a green screen, or any plain color
- Filters: vivid, warm, cool, faded, dramatic and noir
- Exposure, contrast, saturation, warmth and hue
- Tint a picture, or recolor a one-color logo
- Crop, move the picture inside its crop, and animate the crop for a slow push-in
- Trim, split, speed up, slow down or freeze video

**Text**

- All of Google Fonts, about 1,950 families, plus your own font files
- Reveal it by letter, word or line: fade, rise, blur, pop or typewriter
- Outlines around the letters
- Boxes that grow to fit the words
- Spelling checked as you type, by your browser

**Design**

- Text, rectangles, ellipses, pictures, video and sound
- Frames that group, clip, or mask with a soft fade
- Auto layout, for buttons and cards that fit what's in them
- Gradients, strokes, shadows, blur, rounded corners and blend modes
- Background blur, for frosted glass or a soft fade behind words
- Align, snap, lock, hide and reorder layers
- Copy and paste between boards, files and other apps

**3D**

- Tilt and turn text, pictures, playing video or a whole frame in perspective
- Swing a phone in, flip a card, or fly over a wall of posts
- Animate it with keyframes, or ask your agent: its guide covers when to use 3D and how

<img src="docs/3d.webp" width="560" alt="A phone turns in 3D and becomes a card, which flips over, and then a wall of posts drifts past in perspective">

**Animation**

- A timeline with keyframes for position, size, rotation, 3D, color, opacity, blur, crop, volume and more
- Easing, including snap, overshoot, bounce and elastic
- Copy one layer's animation to others
- Finds the beat of a song, and snaps the timeline to it
- Music and sound, mixed into the video, with volume you can animate

**Boards and export**

- Vertical (9:16), portrait (4:5), square (1:1) and wide (16:9)
- Several boards side by side in one file, for a carousel or the same post in several sizes
- Change layers on many boards at once, such as the size of every title
- MP4 video at 30 frames a second, with sound
- PNG or JPEG of any moment
- Export selected layers on their own, each a file named after the layer: cropped, on a transparent background, at a scale or an exact width in pixels. Logos in SVG stay sharp at any size, and their SVG can be saved beside the PNG
- Files are plain folders, so they work with Git, iCloud and Dropbox

## Made with it

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/on-the-run.gif" width="225" alt="A vertical reel for a match-3 running game"></td>
    <td align="center" width="50%"><img src="docs/night-owl.gif" width="400" alt="A square post with an animated owl: now open till 2 am"></td>
  </tr>
  <tr>
    <td valign="top"><b>A game launch reel</b><br>Vertical, 24 seconds, from the game's own art and screen recordings. The first 10 are shown.</td>
    <td valign="top"><b>A coffee shop post</b><br>Square, 6 seconds, with no pictures at all. Everything is drawn from shapes and text.</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/carousel.webp" alt="Five slides of a coffee shop's late night menu, each with a different view of the same owl"></td>
  </tr>
  <tr>
    <td colspan="2" valign="top"><b>A carousel</b><br>Five slides from two pictures, cropped differently on each. The picture blurs and fades out behind the words. <a href="#take-them-apart">It comes with the app.</a></td>
  </tr>
</table>

## Get started

You need [Node.js](https://nodejs.org) 22.18 or later, Chrome or Edge, and an AI agent that can use MCP tools. These steps use [Claude Code](https://claude.com/claude-code).

**1. Download it and start it**

```bash
git clone https://github.com/mikemarianodesign/media-stitch-web.git
cd media-stitch-web
npm install
npm start
```

The editor opens in your browser, with the video above ready to play. **Leave that tab open**, because it does all the drawing.

**2. Connect your agent.** In a second terminal window:

```bash
claude mcp add --transport http --scope user media-stitch-web http://localhost:47614/mcp
```

**3. Ask for something**

Start `claude` and type:

> Use Media Stitch Web to make a square post that says "Hello, world". Make it bounce.

It appears in the browser as it's made. When you like it, press **Export** and choose a video or a picture. It's saved in `Media Stitch Web`, in your home folder.

Next time, you only need `npm start`. After you update it (`git pull`), the app says so; press **Restart** in Settings to switch to the new version without going back to the terminal.

### Take them apart

Two files come with the app.

**Media Stitch Web Showcase** is the video at the top of this page. Press Space to play it. To see how a scene was made, click its lock in the layers list, or ask your agent:

> Open the Media Stitch Web Showcase and explain how the green screen scene works.

**Night Owl Carousel** is the five slides above. Change a title's words and the lines around it move to make room. Or make it yours:

> Duplicate the Night Owl Carousel and turn it into a menu for my bakery.

They're your own copies, so change anything. If you delete one, it won't come back by itself, but the originals are in [`examples`](examples).

<details>
<summary><b>Using Cursor, VS Code or another agent</b></summary>

Add this address as an HTTP MCP server in its settings:

```
http://localhost:47614/mcp
```

</details>

<details>
<summary><b>Optional: the Claude Code plugin</b></summary>

Instead of step 2, the plugin connects the app and adds a `reel` skill, so you can say "make a reel" without naming the app. Start `claude` in the `media-stitch-web` folder and run:

```
/plugin marketplace add ./
```

```
/plugin install media-stitch-web@media-stitch-web
```

</details>

## What to ask for

> *Make a square post for Night Owl Coffee. They're now open till 2 am. Give it an owl.*

![An agent building an animated owl poster, layer by layer, in the editor](docs/building.gif)

Say where your files are, and your agent will use them.

**Make something**

> Make a 15-second vertical ad for my app. The screen recordings are in ~/Movies/MyApp and the logo is on my Desktop.

> Turn these three photos into a 10-second Instagram post announcing our summer sale.

**Change it**

> The headline is hard to read. Make it bigger and put something dark behind it.

> Cut everything to the beat of ~/Music/track.wav.

> Make the phone swing in, in 3D.

> Now make a 16:9 version for YouTube.

**Make it better**

> Critique the export and fix the three worst problems.

That last one works on any short video you have, even if it was made somewhere else. Your agent looks at sheets of frames like this one, plus measurements like how long the end card holds and how loud the sound is:

<img src="docs/critique.jpg" width="720" alt="A contact sheet: one frame for every second of a reel">

## Edit it yourself

![The editor: layers on the left, slides side by side in the middle with the title selected on every one, properties on the right, and a timeline below](docs/editor.jpg)

| To | Do this |
|---|---|
| **Add something** | Drop pictures, video or sound on the canvas, or press T for text, R for a rectangle, O for an ellipse |
| **Move or resize it** | Drag it, or pull a handle: ⇧ keeps its proportions, ⌥ resizes from the middle. Use the round knob to rotate. |
| **Move or resize several** | ⇧-click each one, on any slide, then drag them or pull a corner. They all change together, words included. |
| **Make a copy** | Hold ⌥ and drag it. Hold ⇧ too to keep the copy in line |
| **Change the words** | Double-click the text |
| **Add music or a sound effect** | Press the music note, at the bottom of the canvas |
| **Crop a picture or video** | Double-click it and pull the handles. Drag the picture, or use the arrows, to move it inside the crop. Click away when you're done |
| **Change when it appears** | Drag its bar in the timeline, or the bar's ends |
| **Cut to the beat** | Select the song and press Find the beat; dragging in the timeline then snaps to it. Hold Command or Control to drag freely |
| **Group things** | Select them and press ⌘G |
| **Cut a picture to a shape** | Add a frame (**#**), round its corners, and drag the picture into it |
| **Blur part of a picture, fading out** | Put a rectangle over it, set **Background blur**, and change its fill from Solid to Linear. Turn the angle to choose which side fades |
| **Take out a green screen** | Select the picture or video, then press **+** beside **Green screen** |
| **Stretch a button or panel** | Select the picture, set **Sizing** to **Slice**, then set how far in the corners reach |
| **Remove a photo's background** | Select the picture, then check **Remove background**. The first time downloads about 400 MB; after that it takes about 10 seconds, uses about 5 GB of memory while it works, and your photo never leaves your computer |
| **Add a filter, or recolor a logo** | Select the picture, then use **Adjust** or **Tint** |
| **Make a button that fits its words** | Select a frame with text in it, then press **+** beside **Auto layout** |
| **Change every title at once** | Give them the same layer name, select one and press ⌥⌘A, then change it. Or ⌘-click the ones you want |
| **Copy it to another board or file** | ⌘C, go there, ⌘V |
| **Save a still picture** | Move the playhead, then **Export** > **Picture** |
| **Tilt it in 3D** | Select it and use **3D** in the panel on the right: X tips it back or forward, Y turns it left or right, Z is how strong the perspective is |
| **Animate it** | Turn on **Animate**, move the playhead, then move or change something |
| **Zoom** | Pinch, or hold ⌘ (Ctrl) and scroll |
| **Pan** | Scroll with two fingers, or hold Space and drag |

<details>
<summary><b>All the keyboard shortcuts</b></summary>

| Key | |
|---|---|
| Space | Tap to play or pause; hold and drag to pan |
| L | Loop: play over and over, or just once |
| , and . | Back or forward a frame |
| T, R, O | Add text, a rectangle, an ellipse |
| Arrows | Nudge; with ⇧, by 10 |
| S, F | Split at the playhead, freeze the video frame for a second |
| C | Crop |
| ⌘+ and ⌘− | Zoom in, out |
| ⌘0, ⇧1, ⇧2 | Zoom to 100%, fit all boards, fit the selection or board |
| ⌘C, ⌘X, ⌘V | Copy, cut, paste layers or a keyframe. With nothing selected, copies the board. |
| ⌥⌘V | Give the selected layers the animation of the one you copied |
| ⌥⌘A | Select the layers with the same name on every board |
| ⌘G, ⇧⌘G | Group in a frame, ungroup |
| ⌥-drag | Drag out a copy; with ⇧ too, in a straight line |
| ⌘D, Delete | Duplicate, delete |
| ⌘] and ⌘[ | Forward, backward |
| ⌘\, ⇧⌘\ | Hide or show the layers; collapse or expand the timeline |
| ⌘Z, ⇧⌘Z | Undo, redo |
| ⌘O | All files |
| ⌘, | Settings |

On Windows and Linux, use Ctrl for ⌘, Alt for ⌥ and Shift for ⇧.

</details>

<details>
<summary><b>More tips</b></summary>

- **Number fields:** drag the icon or letter sideways to change the number. ⇧ goes ten times faster.
- **Keyframes:** the diamond beside a value adds one. With Animate off, changing something animated moves its whole animation.
- **Snapping:** hold ⌘ (Ctrl) while dragging to turn it off. Hold ⇧ for straight lines, proportions or 15° steps. You can press or let go of ⇧ and ⌥ part way through a drag.
- **Frames:** what's in a frame moves, turns and fades with it. Click picks the frame; double-click goes inside, and ⌘-click goes straight to what's there. Drag something wholly into a frame to put it in, or out to take it out. **Mask** fades the contents wherever the frame's fill is see-through.
- **Pasting:** pictures and words from other apps paste too.
- **Boards:** they sit side by side on the canvas. Click one to work on it, and drag a layer from one to another. ⌘-click layers on several boards to change them all at once. Right-click a board's name to copy, duplicate, move or delete it.
- **Layers:** the front one is first. Drag to reorder, double-click to rename, and ⇧ or ⌘ to pick several. Lock a backdrop so you stop picking it up by accident.
- **Panels:** drag the line between two to resize them. Double-click it to put it back. The arrow at the right of the timeline collapses it and leaves Play showing.

</details>

## Your files

![The Files screen, with a picture of each file](docs/files.jpg)

Press the grid button at the top left, or ⌘O. Click a file to open it. Its **⋮** menu has the rest: rename, duplicate, move to a project, show in Finder, exports, and delete, which moves it to the Trash so you can get it back.

**Projects** keep a game's, an app's or a brand's files together. Press **New project**, then drag files onto it, or use **Move to…** on a file's menu. A project is a real folder, so it's the same in Finder. Your agent knows about them too, and makes new work in the right one.

Files are saved as you work, in `Media Stitch Web` in your home folder.

**Back them up in one click.** Until they're in a cloud folder, **Settings** says they're only on this computer, with a button for each one it finds: iCloud Drive, Google Drive, Dropbox or OneDrive. The files are copied there, checked, and the app carries on from the new place; the old folder goes to the Trash. If the cloud later frees up space by taking files off the computer, their cards say they're downloading and open once they're back. On a Mac, right-click the folder and choose **Keep Downloaded** to keep everything on the computer.

Settings also has the default shape for new files, your fonts, and a switch to keep agents out.

## Questions

**Does it cost anything?** The app is free. Your AI agent may have its own cost.

**Does it upload my files?** The app doesn't. It goes online for two things: fonts, which come from Google when you open the font menu or use one, and the background remover, which is downloaded from Hugging Face and npm the first time you use it. If you set up Settings › Pictures, the descriptions of pictures your agent asks for go to ChatGPT (through Codex, signed in as you) or to the OpenAI API (billed to your key); your key stays in a settings file only you can read, and the page never sees it. Your agent sees screenshots of what it's making, and its provider handles those as it handles the rest of your chat.

**Can I use it without an agent?** Yes. Everything in [Edit it yourself](#edit-it-yourself) works on its own.

**Which fonts can I use?** All of [Google Fonts](https://fonts.google.com), about 1,950 families. Choose one in the font menu or ask your agent for it by name. Each is downloaded the first time it's used, and works offline after that. For any other font, drop the `.ttf` or `.otf` file on the window.

![The font menu, with each name drawn in its own font](docs/fonts.jpg)

**Can I change the style of what it makes?** Yes. The guide it follows is plain text in [`src/server/guide`](src/server/guide).

**Can I keep my videos somewhere else?** Yes, in Settings. Or for one run, start it with a folder: `npm start -- ~/Documents/Videos`.

**Is it safe to leave running?** Only your own computer can reach it, and it refuses requests from other web pages. It doesn't ask before letting an agent on your computer connect, but you can turn agents off in Settings.

### If something's not working

| Problem | Try |
|---|---|
| "Open http://localhost:47614 in Chrome first" | The browser tab was closed. Open that address again. |
| The agent can't connect | Check that `npm start` is still running, and that agents are on in Settings. In Claude Code, type `/mcp` to reconnect. |
| "Port 47614 is taken" | It's probably already running. Look for the tab. |
| "This browser cannot encode video" | Use Chrome or Edge. |
| A file says it's downloading | iCloud or another cloud took it off the computer to save space. It comes back by itself in a moment. |

## Not here yet

Emoji, removing a background from a video without a green screen, and other browsers.

## For developers

```bash
npm run check   # types
npm test        # tests, which GitHub also runs on Windows and a Mac
npm run fonts   # update the list of Google Fonts
```

| | |
|---|---|
| `src/core` | The document, keyframes and edits. Pure, no browser. An agent's edits and yours are the same commands (`edits.ts`). |
| `src/render/skia.ts` | **The only thing that draws.** Canvas, screenshots and MP4 all call it, so they can't disagree. |
| `src/web` | The page: editor, timeline, decoding, critique, and MP4 encoding (WebCodecs, through [Mediabunny](https://mediabunny.dev)). |
| `src/server` | Files on disk, the MCP tools and the guide. |
| `skills` | The Claude Code skill. It only points at the guide. |
| `examples` | Files that are copied in with your own the first time it runs. |

Each video is a folder with a `project.json` and its `media/`, so it works in Git.

## License

[MIT](LICENSE). Icons are [Material Symbols](https://fonts.google.com/icons) by Google, under the [Apache License 2.0](src/web/icons/LICENSE). The On the Run art, in the pictures and video above and in [`examples`](examples), is included so you can see how the example was made. It belongs to its owner, isn't covered by the MIT license, and can't be reused in your own work.
