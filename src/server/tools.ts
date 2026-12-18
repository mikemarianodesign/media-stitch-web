import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { CATEGORIES, GOOGLE, findFonts } from '../core/google.ts'
import { applyEdits, board, describe, layer, seconds, type Imported } from '../core/edits.ts'
import { EFFECTS, MUSIC, makeSound } from '../core/sounds.ts'
import { subtree, type Doc } from '../core/model.ts'
import { beatTime, heardOf, onBoard } from '../core/beat.ts'
import { FORMATS, type Heard, type Page } from './page.ts'
import type { Settings } from './settings.ts'
import type { Store } from './store.ts'
import { TOPICS, guide, type Topic } from './guide.ts'
import { instructions } from './instructions.ts'
import { SHAPES, imageStatus, makeImage } from './images.ts'

const SOUNDS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.mp4', '.mov', '.m4v', '.webm']
/** What to do with a sound: where in it the bang is, and how far it can be turned up. */
const loudest = (r: Heard) => r.peak < 0.0005 ? 'it is silent' : `loudest at ${Math.round(r.at * 100) / 100} s of the file${r.peak < 0.5 ? `, and quiet: volume ${Math.min(Math.round(8 / r.peak) / 10, 10)} brings it to full` : ''}`
const text = (v: unknown) => ({ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v) })

/** A sound made here, brought in like any file. */
async function bringSound(store: Store, e: any, length: number): Promise<Imported> {
  const { name, wav } = makeSound(e, length), dir = await mkdtemp(join(tmpdir(), 'media-stitch-'))
  try {
    await writeFile(join(dir, name), wav)
    return await store.importFile(join(dir, name))
  } finally { await rm(dir, { recursive: true, force: true }) }
}

/** Copy a file in and put it on a board: an agent's import and a file dropped on the page alike. */
export async function place(store: Store, page: Page, path: string, a: any) {
  if (!store.doc) throw new Error('No file is open')
  const project = store.project
  const m = await store.importFile(path)
  if (store.project !== project) throw new Error('Another file was opened meanwhile')
  const r = applyEdits(store.doc, [{ ...a, op: 'import' }], [m]), id = r.outcomes[0]!.id
  if (!id) throw new Error(r.outcomes[0]!.message.replace('0: import refused: ', ''))
  const l = r.doc.boards.flatMap(b => b.layers).find(l => l.id === id)!
  await store.change(r.doc)
  page.show(`Added ${l.name}`)
  return { l, m }
}

export function notExporting(page: Page, name?: string) {
  if (name ? page.exporting.includes(name) : page.exporting.length) throw new Error('Wait for the export to finish')
}

export function tools(store: Store, page: Page, settings: Settings): McpServer {
  const mcp = new McpServer({ name: 'media-stitch-web', version: '0.0.1' }, { instructions })

  const tool = (name: string, description: string, inputSchema: any, run: (a: any) => Promise<any[]>) =>
    mcp.registerTool(name, { description, inputSchema }, async (a: any) => {
      try { return { content: await run(a) } }
      catch (e) { return { isError: true, content: [text(e instanceof Error ? e.message : String(e))] } }
    })
  const doc = (): Doc => store.doc ?? (() => { throw new Error('No file is open; use new_file or open_file') })()
  const boardRef = z.union([z.string(), z.number()]).optional().describe('Board id, name or index. Default: the first.')

  tool('guide', `How to make good work here. Topics: ${Object.entries(TOPICS).map(([k, v]) => `${k} (${v})`).join('; ')}.`,
    { topic: z.enum(Object.keys(TOPICS) as [Topic, ...Topic[]]) }, async a => [text(await guide(a.topic))])

  tool('list_files', 'List the projects and files in the workspace, and which file is open. A project is a folder of files; a file in one is named "Project/File", and that whole name is what the other tools take.', {}, async () =>
    [text({ workspace: store.root, open: store.project, projects: await store.projects(), files: await store.list() })])

  tool('new_file', 'Make a file and open it. Give project to make it in that project (made if it is not there yet); otherwise it goes at the top, with no project.', { name: z.string(), project: z.string().optional().describe('Such as "Pusoy Dos". Put new work for a game or brand in its project.'), preset: z.string().optional().describe('9:16, 4:5, 1:1, 16:9, or a size such as "454x454"') }, async a => {
    await store.create(a.project ? `${a.project}/${a.name}` : a.name, a.preset ?? settings.now.preset, settings.now.duration)
    page.show()
    return [text(describe(doc()))]
  })

  tool('open_file', 'Open a file.', { name: z.string() }, async a => {
    await store.open(a.name)
    page.show()
    return [text(describe(doc()))]
  })

  tool('duplicate_file', 'Copy a file and open the copy, to try something without touching the original. Its exports are not copied.', { name: z.string(), as: z.string().optional().describe('The name of the copy, such as "Launch v2".') }, async a => {
    const as = await store.duplicate(a.name, a.as)
    await store.open(as)
    page.show()
    return [text(describe(doc()))]
  })

  tool('move_file', 'Move a file into a project, or out of one to the top. It keeps its own name.', { name: z.string(), project: z.string().nullable().describe('The project to move it into; null for none.') }, async a => {
    notExporting(page, a.name)
    const to = await store.moveFile(a.name, a.project || null)
    page.show()
    return [text(`Moved to ${to}`)]
  })

  tool('rename_file', 'Rename a file. It stays in its project: give the new name alone.', { name: z.string(), to: z.string() }, async a => {
    notExporting(page, a.name)
    const to = await store.rename(a.name, a.to)
    page.show()
    return [text(`Renamed to ${to}`)]
  })

  tool('find_fonts', 'Look through Google Fonts, most popular first. Any of them can be used as a font by name, and is downloaded the first time. Category Icons is Material Symbols: see apply_edits for icons.',
    { query: z.string().optional().describe('Part of a name.'), category: z.enum(CATEGORIES as [string, ...string[]]).optional(), limit: z.number().min(1).max(200).optional().describe('Default 40.') }, async a => {
      const found = findFonts(GOOGLE.filter(f => !a.category || f.category === a.category), a.query ?? ''), n = a.limit ?? 40
      return [text([...found.slice(0, n).map(f => `${f.family} (${f.category}; ${f.weights.join(' ')})`), ...(found.length > n ? [`and ${found.length - n} more`] : [])].join('\n') || 'None')]
    })

  tool('get_document', 'The open file: boards, layers and keyframes, in the same words the edits take. Values at their default are left out.', { layer: z.string().optional().describe('Only this one and what is in it.') }, async a => {
    const d = doc()
    if (a.layer === undefined) return [text(describe(d))]
    const { b, l } = layer(d, { layer: a.layer }), ids = new Set(subtree(b, l).map(x => x.id))
    return [text(describe(d).boards.find(x => x.id === b.id)!.layers.filter(x => ids.has(x.id)))]
  })

  tool('apply_edits', `Edit the open file. One call is one undo step; a bad edit is refused with a reason and the rest go on.
Each edit is one of:
{op:"add", type:"text"|"rectangle"|"ellipse"|"path"|"frame", board?, in?: frame, under?, to?:"back", props}
{op:"import", path (absolute) or media (already in this file), board?, in?, under?, to?:"back", props} brings in a picture, video or sound and places it. Bring in everything in one call and give each a name in props.
{op:"import", sound, props:{start, volume}} makes a sound and places it: ${Object.entries(EFFECTS).map(([k, v]) => `${k} (${v})`).join('; ')}; or music, with style? ${Object.entries(MUSIC).map(([k, v]) => `${k} (${v.about}; ${v.bpm} bpm)`).join(', ')}, bpm?, length? (default the board's), drop? (when the beat comes in, in seconds; default after one bar). A beat is 60 / bpm seconds, counted from the drop.
{op:"set", layer, props}
{op:"animate", layer, at, duration, from, to, easing}
{op:"keyframe", layer, time, props, easing?, out? (how it leaves, if not as it arrives)}
{op:"clearKeyframes", layer, props?:[names]}  {op:"moveKey", layer, time, to}  {op:"deleteKey", layer, time}
{op:"split", layer, time} cuts in two  {op:"freeze", layer, time, duration} holds a frame of a video, then carries on
{op:"resize", layers, by: 1.5} makes them and all that is in them bigger or smaller, words and animation included; around?: [x, y] stays still  {op:"shift", layer, by} moves a layer and its keys in time  {op:"replace", layer, path or media} swaps its file and keeps the rest  {op:"duplicate", layer, to?: board, props?} copies it and all that is in it, with those props; then change the parts, as "Card 2/Title"  {op:"toBoard", layers:[...], to: board, by?:[x, y]} moves layers to another board
{op:"delete", layer}  {op:"order", layer, to:"front"|"back"|"forward"|"backward"}
{op:"frame", layers:[...], props?} groups layers in a new frame  {op:"unframe", layer} ungroups  {op:"place", layers:[...], in: frame or null, or before or after: layer}
{op:"board", board?, name?, duration?, background?, preset? (or a size, "454x454"), size? [w, h], beat? {bpm, first: seconds}, index? (its place in the row)}  {op:"addBoard", name, preset}  {op:"duplicateBoard", board, name?}  {op:"deleteBoard", board}
Once a board has a beat (find_beat gives it one), any time may be in beats: at:"b8" is 8 beats after the first, "b8.5" half way to the next, and duration:"b2" lasts two.
layer is an id, a unique name, or "frame/name" for something in a frame, so a layer added earlier in the batch can be named later in it.
Animatable props: frame, center, x, y, size, rotation, rotateX and rotateY (3D tilt in degrees about the anchor, as in CSS: rotateX tips the top away, rotateY turns the right side away; a frame tilts with all that is in it), perspective (the eye's distance in points, default 1500; 600 is dramatic, 4000 nearly flat), scale, opacity, blur, backgroundBlur (frosted glass: a rectangle, ellipse or frame blurs what is behind it; its fill must be see-through, like #FFFFFF40; a gradient that fades to alpha 00 fades the blur out too), cornerRadius, fontSize, reveal, volume, fill, textColor, drawFrom and drawTo (rectangles, ellipses and paths: how much of the outline is drawn, as fractions of the way round, from twelve o'clock clockwise on an ellipse; drawTo may pass 1 to go on past twelve; trimmed, only the stroke shows: a ring gauge is an ellipse with a stroke and drawTo 0.7, and animating drawTo draws a line in), bend (text: curved into an arc, as a share of a circle, -100 to 100; 30 arches gently over its middle, -30 smiles; the words keep their size and stay centred in the box; for a ring of fixed size use path "circle" instead), pathOffset (text on a path: where along it the words sit, as a fraction; with align center, 0.5 on a circle is six o'clock), crop [x, y, width, height] in fractions of the picture, or cropPixels in its own pixels (animate it for a push-in; null resets); the box shows only that part. On pictures and videos: exposure, contrast, saturation, warmth (each -1 to 1), hue (degrees), tintAmount (0 to 1).
Other props: name, hidden, locked (the person cannot pick it up on the canvas; lock backdrops and glows), start, end, anchor, blend (normal, multiply, screen, overlay, plus), stroke {color (a hex colour or a gradient; a sweep goes round a ring), width, cap: butt|round|square, dash: [on, off] in points (round a closed outline the dashes stretch so a whole number fit, from twelve o'clock: a segmented ring; two rings with the same dash line up, so a trimmed one over a full one lights some of its segments)} (on text, an outline: with textColor "#00000000" the letters are only an outline), path (on a path layer, its shape as SVG path data, stretched to the layer's box; on text, the line the words follow: "circle" for round the ellipse in the text's box, starting at twelve o'clock clockwise, or SVG path data; letters straddle the line; null for none), halftone {size: the dots' pitch in points, angle: the way they get smaller (0 right, 90 down, -90 up), fade: 0 to 1, how much smaller at that end, shape: circle or square (soft-cornered)} or null (any layer drawn as a grid of dots, each as big as the layer is solid under it: halftone digits are bold text with this), tabular (text: every digit the same width, so a clock or counter keeps its place as it changes; use it for times and numbers that tick), textFill (text: a gradient for the letters, as fill takes, over the words' box; null for textColor), pathReverse (true: go the other way along it, so words at the bottom of a circle read left to right with their tops toward the middle), shadow {color,x,y,blur}, text, font (any Google Font by its exact name; see find_fonts), weight (100 to 900), align, lineHeight, letterSpacing (% of size), revealStyle, revealUnit, sizing (fill, fit), slice {left, top, right, bottom: how far in each cut is, as fractions of the picture; cornerScale: 1 is a pixel to a point; center: stretch or tile} (on a picture, nine-slice: button or panel art stretches to any box and its corners keep their size) or null, filter (none, vivid, warm, cool, faded, dramatic, noir: sets the five picture dials at once), greenScreen {color, reach, soft, spill} (takes a colour out, green or any other; color is the screen's as filmed, so look first; reach, soft and spill are 0 to 1) or null, tint {color, mode: flat (a one-colour logo recoloured), color (keeps the light and dark), multiply, screen, overlay} or null, trimStart, sync [source seconds, board seconds] (instead of trimStart: that moment of the clip lands on that moment of the board), speed, muted, freezeAt (source seconds), fit for text (box; width: the box is as big as the words; height: as tall as they wrap).
Frame props: clip (default true), mask (contents show only where the fill is opaque, so a gradient to a transparent colour fades a picture out), layout {flow:"row"|"column", gap, padding:[sides, top and bottom], align and justify: start|center|end (justify also between), hug: both|width|height|none} or null. In a layout a child may set fillWidth, fillHeight.
fill and background are a hex colour or {colors:[...], stops?, angle (0 right, 90 down; for a sweep, where it starts, clockwise from twelve), kind:"linear"|"radial"|"sweep"}.
Icons: a text layer in a Material Symbols font (Rounded, Outlined or Sharp, each also "... Filled"), whose text is the icon's name as on fonts.google.com/icons, such as favorite, directions_run, footprint, stairs, battery_5_bar, local_fire_department, bedtime, play_arrow, search, settings, chevron_right. fontSize is the icon's size, textColor its colour, weight 200 to 700 its line; give it a square box and fit "box". One icon a layer.
Watch faces and dials: make the board round-display sized (preset "454x454"), put rings and gauges on ellipses (stroke, cap round, drawFrom/drawTo), and labels on text with path "circle" in a box the size of the ring.`,
    { edits: z.array(z.record(z.string(), z.any())), brief: z.boolean().optional().describe('For a big batch: reply only with what was refused, what to note, and what files came in.') }, async a => {
      const before = doc(), project = store.project, files: (Imported | string)[] = [], seen = new Map<string, Imported | string>()
      for (const [i, e] of a.edits.entries()) if (e.op === 'import' || (e.op === 'replace' && (e.path || e.media))) {
        if (e.op === 'import' && e.sound !== undefined) {
          try { files[i] = await bringSound(store, e, lengthAt(a.edits.slice(0, i), before, e.board)) } catch (x) { files[i] = (x as Error).message }
          continue
        }
        let path = ''
        try { path = held(before, e) } catch (x) { files[i] = (x as Error).message; continue }
        files[i] = seen.get(path) ?? await store.importFile(path).catch((x: Error) => x.message)
        seen.set(path, files[i]!)
      }
      // Copying files takes a while, and the person may have moved on.
      if (store.project !== project) throw new Error('Another file was opened meanwhile')
      const r = applyEdits(doc(), a.edits, files)
      // A sound's bang is seldom at its start, and the server cannot hear.
      const told = new Map<string, string>()
      if (page.open) for (const [i, o] of r.outcomes.entries()) {
        const f = files[i]
        if (!o.ok || !f || typeof f === 'string' || f.kind !== 'audio' || a.edits[i].sound !== undefined || f.duration > 10) continue
        if (!told.has(f.file)) told.set(f.file, await page.listen(join(store.dir(project!), 'media', f.file)).then(h => `; ${loudest(h)}`, () => ''))
        o.message += told.get(f.file)
      }
      if (store.project !== project) throw new Error('Another file was opened meanwhile')
      const done = r.outcomes.filter(o => o.ok).length
      if (done) { await store.change(r.doc); page.show(`${done} edit${done === 1 ? '' : 's'} made`) }
      const say = a.brief ? r.outcomes.filter((o, i) => !o.ok || /Note:/.test(o.message) || files[i]) : r.outcomes
      return [text([...say.map(o => o.message), ...(a.brief ? [`${done} of ${a.edits.length} edits made`] : [])].join('\n'))]
    })

  tool('find_beat', 'Listen to a sound: the tempo of music, how hard each beat lands, where its bars start, where it builds and drops, and its loudest moment. Give a layer, trimmed and placed already, and its board takes on that beat: edits can then say times in beats, and dragging in the timeline snaps to them. Or a path, only to hear about it.',
    { layer: z.string().optional().describe('A sound, or a video with sound.'), path: z.string().optional().describe('Absolute path.') }, async a => {
      const d = doc, b = a.layer ? d().boards.find(b => b.layers.some(l => l.id === a.layer || l.name === a.layer)) : undefined
      const l = b?.layers.find(l => l.id === a.layer) ?? b?.layers.find(l => l.name === a.layer)
      if (a.layer ? l?.type !== 'audio' && l?.type !== 'video' : !a.path) throw new Error(a.layer ? `No sound or video called ${a.layer}` : 'Give a layer or a path')
      const path = l ? join(store.dir(store.project!), 'media', l.media!) : a.path
      if (!isAbsolute(path) || !SOUNDS.includes(extname(path).toLowerCase()) || !await stat(path).catch(() => null)) throw new Error(`No sound at ${path}`)
      const project = store.project, r = await page.listen(path, b && l ? heardOf(l, b) : undefined), s = (v: number) => Math.round(v * 1000) / 1000
      const from = l ? ` from ${s(l.trimStart)} s` : '', loud = `how loud each second${from} is, in LUFS: ${r.levels.map(v => v === null || v < -60 ? 'silent' : Math.round(v)).join(' ')}\n${loudest(r)}`
      if (!r.music) return [text(`No steady beat in it.\n${loud}`)]
      const { beat, beats, bars } = r.music, heard = `${s(beat.bpm)} bpm: a beat is ${s(60 / beat.bpm)} s, and ${bars ? 'a bar seems to start' : 'one falls'} at ${s(beat.first)} s of the file`
      const on = b && l && store.project === project ? onBoard(beat, l) : null
      // The board counts from the first beat it hears, which may be a bar or so on from where the counting began.
      const shown = on && l ? beats.slice(Math.max(0, Math.round((on.first - (l.start + (beat.first - l.trimStart) / l.speed)) * on.bpm / 60))) : beats
      const hard = `how hard each beat lands, 0 to 9, from ${on ? '"b0"' : 'there'}, in fours: ${Array.from({ length: Math.ceil(Math.min(shown.length, 128) / 4) }, (_, i) => shown.slice(i * 4, i * 4 + 4).join(' ')).join(' | ')}`
      if (!on || !b) return [text(`${heard}\n${hard}\n${loud}`)]
      await store.change(applyEdits(d(), [{ op: 'board', board: b.id, beat: on }]).doc)
      page.show(`Found the beat: ${s(on.bpm)} bpm`)
      return [text(`${heard}\n${b.name} now counts in it: "b0" is ${s(on.first)} s, "b4" ${s(beatTime(on, 4))} s, and the last is "b${Math.floor((b.duration - on.first) * on.bpm / 60)}". ${bars ? 'Bars seem to start on every fourth from "b0".' : 'Which beats start bars could not be told; look for a pattern in the numbers.'} Put the biggest moments on the hardest beats.\n${hard}\n${loud}`)]
    })

  tool('import_media', 'Copy one image, video or audio file into the open file and place it as a layer; for several, apply_edits with op import. Give path, or media to place something the file already holds. props are as in apply_edits; with no frame it is fitted to 70% of the board.',
    { path: z.string().optional().describe('Absolute path on this computer.'), media: z.string().optional().describe('The media filename or layer name get_document reports.'), board: boardRef, in: z.string().optional().describe('A frame to put it in. It covers the frame unless props say otherwise.'), under: z.string().optional(), to: z.literal('back').optional(), props: z.record(z.string(), z.any()).optional() }, async a => {
      const { l, m } = await place(store, page, held(doc(), a), a)
      return [text({ layer: l.id, name: l.name, kind: m.kind, natural: [m.width, m.height], duration: m.duration })]
    })

  tool('get_screenshot', 'See the board at one or more moments, exactly as it exports.',
    { times: z.array(z.union([z.number(), z.string()])).min(1).max(40).optional().describe('Seconds, or beats as "b8". Default [0].'), board: boardRef, width: z.number().min(100).max(1920).optional().describe('Pixels across. Default 480, or 240 each on a sheet.'),
      sheet: z.boolean().optional().describe('All the times on one picture: cheaper, and best for a look at the whole thing.'), colors: z.array(z.tuple([z.number(), z.number()])).max(20).optional().describe('Points [x, y] on the board to read the colour of, such as to match a background to footage.') }, async a => {
      const times: number[] = (a.times ?? [0]).map((t: any) => seconds(board(doc(), a.board), t))
      if (times.length > 12 && !a.sheet) throw new Error('Up to 12 at once, or 40 with sheet')
      const r = await page.screenshot(doc(), board(doc(), a.board), times, a.width ?? (a.sheet ? 240 : 480), { sheet: !!a.sheet, colors: a.colors })
      return [
        ...r.images.flatMap((data, i) => [text(a.sheet ? `Left to right: ${times.map(t => `${t}s`).join(', ')}` : `${times[i]}s`), { type: 'image' as const, data, mimeType: 'image/jpeg' }]),
        ...(a.colors?.length ? [text('Colours:\n' + r.colors.map((c, i) => `${times[i]}s: ${c.map((h, k) => `[${a.colors[k]}] ${h}`).join('  ')}`).join('\n'))] : []),
        ...(r.warnings.length ? [text('Warnings:\n' + r.warnings.join('\n'))] : []),
      ]
    })

  /** How long the board will be once the edits before this one are made: music is made to fit. */
  const lengthAt = (edits: any[], d: Doc, ref: any): number => board(applyEdits(d, edits.filter(e => ['board', 'addBoard', 'duplicateBoard', 'deleteBoard'].includes(e?.op))).doc, ref).duration

  /** Stored by content, so bringing the same file in again costs nothing. */
  const held = (d: Doc, a: any): string => {
    if (a.path) return a.path
    const l = d.boards.flatMap(b => b.layers).find(l => l.media && (l.media === a.media || l.name === a.media))
    if (!l) throw new Error(a.media ? `No media called ${a.media}` : 'Give a path or media')
    return join(store.dir(store.project!), 'media', l.media!)
  }
  const report = (j: { id: string; path?: string; said?: string; error?: string }) =>
    text(j.said && !j.error ? j.said : j.path ? `Exported to ${j.path}` : j.said ?? (j.error ? `Failed: ${j.error}` : `Still working. Call job_status {"job":"${j.id}"}`))

  tool('export', 'Export a board as an MP4, its sound brought to -14 LUFS with safe peaks, or one moment of it as a PNG or JPEG. A long one replies with a job id. With no name it replaces the last; with one, such as "Launch v2", nothing is ever replaced.',
    { board: boardRef, name: z.string().optional(), format: z.enum(FORMATS).optional().describe('Default mp4.'), time: z.number().min(0).optional().describe('For a picture: seconds. Default: the board\'s last moment.'), scale: z.number().min(0.25).max(3).optional().describe('For a picture: 2 is twice the pixels. Default 1.'), asMixed: z.boolean().optional().describe('Leave the loudness as it is.') }, async a =>
      [report(await page.wait(page.export(doc(), store.project!, board(doc(), a.board), a), 45))])

  tool('export_layers', 'Export layers on their own, each as its own file named after the layer: cropped to it, with a transparent background as PNG. For logos and other artwork to use elsewhere. An SVG is redrawn sharp at any size; a photo exported bigger than it is comes with a warning. A frame comes with everything in it.',
    { board: boardRef, layers: z.array(z.string()).min(1).max(200).describe('Layer ids or names.'), format: z.enum(['png', 'jpg']).optional().describe('Default png. JPEG has no transparency, so it keeps the board\'s background.'),
      width: z.number().min(1).max(8192).optional().describe('Pixels across each picture, such as 2000. Instead of scale.'), scale: z.number().min(0.1).max(32).optional().describe('Pixels per point on the board. Default 1.'),
      padding: z.number().min(0).max(2000).optional().describe('Points of space round each, on the board\'s scale. Default 0.'), svg: z.boolean().optional().describe('Also save each SVG picture\'s own file beside its PNG.'),
      time: z.number().min(0).optional().describe('Seconds. Default the board\'s last moment, or the nearest a layer is on screen.') }, async a =>
      [report(await page.wait(page.exportLayers(doc(), store.project!, board(doc(), a.board), a.layers, a), 45))])

  tool('remove_background', 'Cut what a photo is of out of it, with no green screen needed. Pictures only. The first ever takes a few minutes, to download what does it, and may reply with a job id. set cutoutOn: false puts the background back.', { layer: z.string() }, async a => { doc(); return [report(await page.wait(page.cutout(a.layer), 45))] })

  tool('generate_image', 'Have a picture made from a description and placed in the open file, for a shot there is no real art for: a product photo, a prop, a backdrop. The product\'s own art, screens and footage come first; this is for what they do not have. Made with whatever the person set up in Settings › Pictures (ChatGPT, or an OpenAI key); if nothing is, it says so: tell them where, and carry on without. Unbranded, with no text, unless text is true. Takes a minute or two and replies with a job id. Look at what came back before using it, and remove_background on it for a cut-out.',
    { prompt: z.string().min(10).max(4000).describe('The picture, as a photographer or illustrator would be briefed: the subject, the setting, the light, the style and the palette of the product it is for, and where to leave calm space for words.'),
      name: z.string().describe('The layer\'s name, such as "Toy camera".'), shape: z.enum(Object.keys(SHAPES) as [keyof typeof SHAPES, ...(keyof typeof SHAPES)[]]).optional().describe('square 1024x1024, portrait 1024x1536, landscape 1536x1024. Default square.'),
      draft: z.boolean().optional().describe('Cheaper and rougher, to try an idea. Only with an OpenAI key; ChatGPT has one quality.'), text: z.boolean().optional().describe('The picture is meant to have lettering in it, spelled in the prompt.'),
      board: boardRef, in: z.string().optional(), under: z.string().optional(), to: z.literal('back').optional(), props: z.record(z.string(), z.any()).optional().describe('As in apply_edits; with no frame it is fitted to 70% of the board.') }, async a => {
      doc()
      const st = await imageStatus(settings)
      if (!st.using) throw new Error(st.why)
      const project = store.project
      page.say(`Making a picture with ${st.using === 'chatgpt' ? 'ChatGPT' : 'OpenAI'}: ${a.name}`, true)
      return [report(await page.wait(page.track(async () => { try {
        const { png, by } = await makeImage(settings, a)
        if (store.project !== project) throw new Error('Another file was opened meanwhile')
        const dir = await mkdtemp(join(tmpdir(), 'media-stitch-'))
        try {
          const file = join(dir, `${a.name.replace(/[^\w -]+/g, '').trim() || 'Picture'}.png`)
          await writeFile(file, png)
          const { l, m } = await place(store, page, file, { board: a.board, in: a.in, under: a.under, to: a.to, props: { name: a.name, ...a.props } })
          return `Made with ${by === 'chatgpt' ? 'ChatGPT' : 'the OpenAI API'} and placed as layer ${l.id} "${l.name}", ${m.width}x${m.height}. Look at it with get_screenshot before using it.`
        } finally { await rm(dir, { recursive: true, force: true }) }
      } catch (e) {
        // The "Making a picture" note stays up until something replaces it: on success, placing it does.
        page.say(`The picture did not come out: ${(e as Error).message}`)
        throw e
      } }), 45))]
    })

  tool('show_ideas', 'Show the person two to four ideas side by side in the browser, each with the opening frame of one of the open file\'s boards, for them to choose one, or ask for others. Make the boards first. It replies with a job id until they have. Then tell them in chat, in a line, that the ideas are in the browser, and call job_status with seconds as long as your client lets a tool call run, so their pick reaches you the moment they make it: 600 where calls may run that long (Claude Code), 50 where they stop at a minute (most others); again while it is still open. The page tells them whether an agent is waiting.',
    { ideas: z.array(z.object({ name: z.string().max(60), about: z.string().max(300).describe('Two plain sentences: what happens, and why someone keeps watching.'), board: z.union([z.string(), z.number()]).describe('Its board: id, name or index.') })).min(2).max(4), best: z.string().optional().describe('The name of the one you would make.') }, async a => {
      const ideas = a.ideas.map((i: any) => ({ ...i, board: board(doc(), i.board).id }))
      if (new Set(ideas.map((i: any) => i.name)).size < ideas.length) throw new Error('Give each idea a name of its own')
      return [report(await page.wait(page.ideas(doc(), ideas, a.best), 45))]
    })

  tool('job_status', 'Wait for an export, a background to be removed, a picture to be made, or an idea to be chosen.', { job: z.string(), seconds: z.number().min(1).max(600).optional().describe('How long to wait at most. Default 45. For a person choosing, as long as your client lets a call run, up to 600: many stop a call at 60.') }, async a => [report(await page.wait(a.job, a.seconds ?? 45))])

  tool('critique', 'Watch a finished video and get contact, phone-size, cut and fast-move sheets, with what can be measured: empty frames, still stretches, the end hold, loudness. Any video on this computer, so also a way to look through footage. Then score it as guide topic critique says. With from and to, or times, it only shows you those moments closely.',
    { path: z.string().optional().describe('Absolute path. Default: the open file\'s newest export.'), hits: z.array(z.union([z.number(), z.string()])).max(40).optional().describe('Seconds, or beats of the open file as "b8", that should have a sound.'),
      from: z.number().min(0).optional().describe('Look closely from here, in seconds: up to 40 frames, so every frame of 1.3 s or less.'), to: z.number().min(0).optional(), footage: z.boolean().optional().describe('It is raw footage: do not judge it as a finished video.'), times: z.array(z.number().min(0)).max(9).optional().describe('Look at the 16 frames around each of these.'),
      grid: z.boolean().optional().describe('With times: one large picture of each instead, ruled in the video\'s pixels, to measure where things are for cropPixels.'), sheets: z.array(z.enum(['contact', 'phone', 'cuts', 'moves'])).optional().describe('Only these sheets. Default all.') }, async a => {
      const path = a.path ?? await store.lastExport()
      if (!path) throw new Error('Nothing has been exported; use export, or give a path')
      if (!isAbsolute(path) || !['.mp4', '.mov', '.m4v', '.webm'].includes(extname(path).toLowerCase()) || !await stat(path).catch(() => null)) throw new Error(`No video at ${path}`)
      const r = await page.critique(path, (a.hits ?? []).map((t: any) => seconds((b => b.boards.find(b => b.beat) ?? b.boards[0]!)(doc()), t)), a.from !== undefined || a.to !== undefined || a.times?.length || a.grid ? { from: a.from, to: a.to, times: a.times, grid: a.grid } : null, { footage: a.footage, sheets: a.sheets })
      return [
        text(`${path}\n${r.findings}`),
        ...r.images.flatMap(i => [text(i.name.toUpperCase()), { type: 'image' as const, data: i.data, mimeType: 'image/jpeg' }]),
      ]
    })

  return mcp
}
