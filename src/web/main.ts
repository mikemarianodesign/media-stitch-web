import { EFFECTS, MUSIC, makeSound, type Sound } from '../core/sounds.ts'
import CanvasKitInit, { type CanvasKit, type Image, type Surface } from 'canvaskit-wasm'
import wasm from 'canvaskit-wasm/bin/canvaskit.wasm?url'
import { quantize } from '../core/keyframes.ts'
import { bounds } from '../core/geometry.ts'
import { PRESETS, isVisible, shownMedia, layerEnd, moves, tops, pictureTime, sourceTime, type Board, type Doc } from '../core/model.ts'
import { Renderer, type Assets } from '../render/skia.ts'
import { copyBoard, pasteAnimation, startClipboard } from './clipboard.ts'
import { crop, finishTyping, overlay, point, startEditing, type, slide } from './edit.ts'
import { icon, keys, setIcon } from './icons.ts'
import { actions, inspector } from './inspector.ts'
import { haveAll, loadFonts } from './fonts.ts'
import { layers, startLayers, toggleLayers } from './layers.ts'
import { Media, clips } from './media.ts'
import { cutOut } from './cutout.ts'
import { critique } from './critique.ts'
import { chooseIdea } from './ideas.ts'
import { beatIn, listen } from './listen.ts'
import { beatTime, heardOf, onBoard } from '../core/beat.ts'
import { exportVideo, layerPicture, picture, screenshot } from './output.ts'
import { exportLayers } from './layerexport.ts'
import { boardAt, carryOver, centerBoard, fitBoard, place, row, startView, view, spaceDown, startSpace, zoomKey } from './view.ts'
import { startPanes } from './panes.ts'
import { alike, app, arrived, board, change, changed, chosen, chosenTops, playhead, playheads, commit, doc, measureWith, now, onChange, post, remeasure, seen, select, selected, within } from './state.ts'
import { follow, startTimeline, timeline } from './timeline.ts'
import { addFonts, isFont, showSettings, startSettings } from './settings.ts'
import { filesChanged, newFileProject, showFiles, startFiles } from './files.ts'
import { $, attempt, el, menu, toast, topmost } from './ui.ts'
import { phone, startPhone } from './phone.ts'

const ck: CanvasKit = await CanvasKitInit({ locateFile: () => wasm })
const renderer = new Renderer(ck)
const media = new Media(renderer, phone.matches)
measureWith(renderer.textSize)
await loadFonts(renderer)

type Frames = Map<string, HTMLCanvasElement | OffscreenCanvas>
let frames: Frames = new Map()
/** The boards not being worked on: their clips' frames where each one's playhead was left. */
const held = new Map<string, { key: string; frames: Frames }>()
/** A layer dragged over another board is still drawn with the frame it had. */
const assets = () => media.assets(new Map([...[...held.values()].flatMap(h => [...h.frames]), ...frames]))

// MARK: canvas

const canvas = $<HTMLCanvasElement>('canvas')
const gl = ck.MakeWebGLContext(ck.GetWebGLContext(canvas))!
let surface: Surface | null = null

/** The canvas covers the whole stage, and the board is drawn on it wherever the view has it. */
function fit() {
  const w = Math.max(Math.round($('stage').clientWidth * devicePixelRatio), 1), h = Math.max(Math.round($('stage').clientHeight * devicePixelRatio), 1)
  if (!surface || canvas.width !== w || canvas.height !== h) {
    surface?.delete()
    canvas.width = w; canvas.height = h
    surface = ck.MakeOnScreenGLSurface(gl, w, h, ck.ColorSpace.SRGB)
  }
  place()
  draw()
}
function draw() {
  const b = board()
  // Hidden, not taken out, or what it is in would close up around it.
  const visible = b && app.editing ? { ...b, layers: b.layers.map(l => l.id === app.editing ? { ...l, opacity: 0, keys: l.keys.map(k => ({ ...k, values: { ...k.values, opacity: undefined } })) } : l) } : b
  if (visible && surface) {
    const d = devicePixelRatio, k = view.k * d, pictures = assets()
    beside(surface, pictures)
    renderer.drawBoard(surface, visible, app.time, pictures, k, app.playing ? null : app.cropping, [view.x * d, view.y * d], true)
  }
  if (b) {
    $('clock').textContent = `${app.time.toFixed(2)} / ${b.duration.toFixed(2)} s`
    $('timeline').style.setProperty('--head', app.time / b.duration * 100 + '%')
    follow()
  }
}
/** The other boards. While one plays they are a picture, so playing costs the same however many there are. */
let backdrop: { image: Image; key: string; doc: Doc | null } | null = null
function beside(s: Surface, pictures: Assets) {
  const d = devicePixelRatio, c = s.getCanvas(), key = [view.x, view.y, view.k, canvas.width, canvas.height, board()!.id].join()
  if (!app.playing || backdrop?.key !== key || backdrop.doc !== doc()) { backdrop?.image.delete(); backdrop = null }
  c.clear(ck.TRANSPARENT)
  if (backdrop) return c.drawImage(backdrop.image, 0, 0, null)
  const others = row().filter(({ b, x }) => b.id !== board()!.id && view.x + (x + b.width) * view.k > 0 && view.x + x * view.k < view.width)
  for (const { b, x } of others) renderer.drawBoard(s, b, playhead(b), pictures, view.k * d, null, [(view.x + x * view.k) * d, view.y * d], true)
  if (app.playing && others.length) backdrop = { image: s.makeImageSnapshot(), key, doc: doc() }
}
new ResizeObserver(() => { fit(); overlay() }).observe($('stage'))

/** A scrub replaces its own earlier request; only the newest moment is decoded. */
let wanted = 0, decoding = false
async function settle() {
  wanted++
  if (decoding) return
  decoding = true
  try {
    for (let n = -1; n !== wanted && !app.playing;) {
      n = wanted
      const b = board(); if (!b) break
      await media.loadImages(b)
      const f = await media.framesAt(b, app.time, 1280)
      if (app.playing) break
      frames = f
      draw()
      if (n === wanted) await settleOthers(() => n !== wanted || app.playing)
    }
  } catch (e) { toast(String(e)) } finally { decoding = false }
}
/** The other boards' pictures, and their clips' frames where they have changed. */
async function settleOthers(stop: () => boolean) {
  const ids = doc()?.boards.map(b => b.id) ?? []
  for (const id of held.keys()) if (!ids.includes(id)) held.delete(id)
  for (const { b } of row()) {
    if (stop()) return
    if (b.id === board()?.id) continue
    const t = playhead(b), key = JSON.stringify([t, b.duration, clips(b).map(l => [l.id, l.media, l.start, l.end, l.trimStart, l.speed, l.freezeAt]), b.layers.filter(l => l.type === 'image').map(shownMedia)])
    if (held.get(b.id)?.key === key) continue
    await media.loadImages(b)
    const f = await media.framesAt(b, t, 1280)
    if (stop()) return
    held.set(b.id, { key, frames: f })
    draw()
  }
}
function seek(t: number) {
  const b = board(); if (!b) return
  app.time = quantize(Math.min(Math.max(t, 0), b.duration))
  changed(); settle()
}

// MARK: playing

let run = 0
let audio: AudioContext | null = null
let nodes: AudioBufferSourceNode[] = []

let loop = localStorage.getItem('loop') === 'on'
function setLoop(on: boolean) {
  loop = on
  localStorage.setItem('loop', on ? 'on' : 'off')
  $('loop').ariaPressed = String(on)
}

async function play() {
  const b = board(); if (!b || app.playing) return
  app.playing = true
  const mine = ++run
  setIcon($('play'), 'pause')
  finishTyping()
  overlay()
  if (app.time >= b.duration - 0.05) app.time = 0
  audio ??= new AudioContext()
  await audio.resume()
  await media.loadImages(b)
  nodes = await media.schedule(audio, b, app.time, () => audio!.currentTime + 0.05)
  if (mine !== run) { for (const n of nodes) n.stop(); return }
  const t0 = audio.currentTime + 0.05 - app.time
  // Ready before the end, so that going round does not show a clip's last frame first.
  const opening = media.framesAt(b, 0, 1280).catch(() => null)
  for (const l of clips(b)) pump(b, l.id, mine)
  const tick = () => {
    if (mine !== run) return
    const t = audio!.currentTime - t0
    if (t >= b.duration) {
      if (!loop) { pause(); seek(0); return }
      opening.then(f => {
        if (mine !== run) return
        halt()
        app.time = 0
        if (f) frames = f
        play()
      })
      return
    }
    app.time = Math.max(t, 0)
    draw()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** One clip, decoded forwards and shown against the playhead. Frames that are already late are skipped. */
async function pump(b: Board, id: string, mine: number) {
  const l = b.layers.find(l => l.id === id)!
  const wait = () => new Promise(requestAnimationFrame)
  while (mine === run && app.time < l.start - 0.2) await wait()
  if (mine !== run || app.time >= layerEnd(l, b)) return
  if (l.freezeAt !== null) {
    const f = await (await media.sink(l, 1280)).getCanvas(l.freezeAt)
    if (f && mine === run) frames.set(id, f.canvas)
    return
  }
  const it = (await media.sink(l, 1280)).canvases(pictureTime(l, Math.max(app.time, l.start)))
  for await (const f of it) {
    while (mine === run && f.timestamp > l.trimStart + (app.time - l.start) * l.speed) await wait()
    if (mine !== run || app.time >= layerEnd(l, b)) break
    if (f.timestamp + f.duration >= sourceTime(l, app.time) - 0.1 && isVisible(l, b, app.time)) frames.set(id, f.canvas)
  }
}
function halt() {
  app.playing = false; run++
  for (const n of nodes) { try { n.stop() } catch { /* not started */ } }
  nodes = []
}
function pause() {
  if (!app.playing) return
  halt()
  setIcon($('play'), 'play_arrow')
  seek(app.time)
}

// MARK: panel

/** Work on another board, where it is. */
function focus(id: string, keep: string[] = []) {
  const from = board(), to = doc()?.boards.find(b => b.id === id)
  if (!from || !to || from === to) return
  pause(); finishTyping()
  playheads.set(from.id, app.time)
  held.set(from.id, { key: '', frames })
  app.time = playhead(to)
  frames = held.get(id)?.frames ?? new Map()
  held.delete(id)
  app.boardID = id; app.cropping = null; app.hover = null
  app.guides = { x: null, y: null }
  select(keep)
  settle()
}
/** And bring it into view. */
function go(id: string) {
  const was = view.fitted
  focus(id)
  if (was === 'board') fitBoard()
  else if (!was) centerBoard()
}
function boardMenu(id: string, under: HTMLElement) {
  focus(id)
  menu(under, [
    ['content_copy', 'Copy', () => copyBoard()],
    ['dashboard', 'Duplicate', async () => { const [made] = await commit([{ op: 'duplicateBoard', board: id }]); if (made) go(made) }],
    ...([[-1, 'keyboard_arrow_left', 'Move left'], [1, 'keyboard_arrow_right', 'Move right']] as const).flatMap(([by, glyph, word]) => {
      const i = doc()!.boards.findIndex(b => b.id === id) + by
      return i < 0 || i >= doc()!.boards.length ? [] : [[glyph, word, () => { commit([{ op: 'board', board: id, index: i }]) }] as [string, string, () => void]]
    }),
    ...(doc()!.boards.length > 1 ? [null, ['delete', 'Delete', () => { commit([{ op: 'deleteBoard', board: id }]); toast('Deleted the board. Undo brings it back.') }, true] as [string, string, () => void, boolean]] : []),
  ])
}
function boards() {
  const d = doc(), b = board()
  const tab = (text: string, run: () => void) => { const el = document.createElement('button'); el.textContent = text; el.onclick = run; return el }
  const key = JSON.stringify([d?.boards.map(x => [x.id, x.name]), b?.id])
  if ($('boards').dataset.key === key) return
  $('boards').dataset.key = key
  $('boards').replaceChildren(...(d ? [...d.boards.map(x => { const el = tab(x.name, () => go(x.id)); el.ariaPressed = String(x.id === b?.id); el.oncontextmenu = e => { e.preventDefault(); boardMenu(x.id, el) }; return el }),
    Object.assign(tab('', async () => {
      const now = board()!, preset = Object.entries(PRESETS).find(([, [w, h]]) => w === now.width && h === now.height)?.[0] ?? '9:16'
      const [id] = await commit([{ op: 'addBoard', preset }])
      if (id) go(id)
    }), { title: 'Add a board', ariaLabel: 'Add a board', className: 'plain' })] : []))
  if (d) $('boards').lastElementChild!.append(icon('add'))
}

const names = $('names')
names.onclick = e => { const id = (e.target as HTMLElement).dataset.id; if (id) focus(id, e.shiftKey || e.metaKey || e.ctrlKey ? [...app.selection] : []) }
names.oncontextmenu = e => { const el = e.target as HTMLElement; e.preventDefault(); if (el.dataset.id) boardMenu(el.dataset.id, el) }
names.ondblclick = e => { const id = (e.target as HTMLElement).dataset.id; if (id) { focus(id); fitBoard() } }

let size = '', last = { project: '', id: '', shape: '' }
onChange(() => {
  const b = board(), next = JSON.stringify([app.project, b?.id, doc()?.boards.map(b => [b.id, b.name, b.width, b.height])])
  if (next !== size) {
    const shape = `${b?.width} ${b?.height}`
    size = next
    if (app.project !== last.project) view.fitted = 'all'
    else if (b && b.id !== last.id) {
      // Pressed, it stays where it is; deleted, there is nowhere to stay.
      if (carryOver(last.id)) { if (view.fitted === 'board') view.fitted = null }
      else { view.fitted = 'all'; app.boardID = b.id; app.time = playhead(b) }
    } else if (shape !== last.shape) view.fitted ??= 'board'
    last = { project: app.project, id: b?.id ?? '', shape }
    fit()
  } else draw()
  if (app.playing) return
  boards(); overlay(); layers(); timeline(); inspector(); ticks(); tools()
  $('record').classList.toggle('on', app.recording)
  document.body.classList.toggle('recording', app.recording)
}, s => toast(s))

/** Seconds along the ruler, as many as there is room to read. */
function ticks() {
  const b = board(), el = $('ticks'), width = $('ruler').clientWidth
  if (!b || !width) return
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60].find(s => s / b.duration * width > 44) ?? 120, key = `${step} ${b.duration} ${b.beat && `${b.beat.bpm} ${b.beat.first} ${width}`}`
  if (el.dataset.key === key) return
  el.dataset.key = key
  el.replaceChildren(...Array.from({ length: Math.ceil(b.duration / step - 1e-6) }, (_, i) => {
    const t = document.createElement('span')
    t.style.left = i * step / b.duration * 100 + '%'
    t.textContent = `${+(i * step).toFixed(1)}s`
    return t
  }))
  // And the beats, unless they would run together.
  const { beat } = b, gap = beat ? 60 / beat.bpm : 0
  if (beat && gap / b.duration * width > 4) for (let n = Math.ceil(-beat.first / gap); beatTime(beat, n) < b.duration; n++) {
    const t = document.createElement('i')
    t.style.left = beatTime(beat, n) / b.duration * 100 + '%'
    if (n % 4 === 0) t.className = 'bar4'
    el.append(t)
  }
}
new ResizeObserver(ticks).observe($('ruler'))

function tools() {
  const l = selected(), b = board()!, inside = l.filter(l => b && app.time > l.start && app.time < layerEnd(l, b))
  const set = (id: string, on: boolean) => { $<HTMLButtonElement>(id).disabled = !on }
  set('group', l.some(l => l.type !== 'audio'))
  set('crop', l.length === 1 && !l[0]!.locked && !l[0]!.slice && ['image', 'video'].includes(l[0]!.type))
  set('split', inside.length > 0)
  set('freeze', inside.some(l => l.type === 'video'))
  $('crop').ariaPressed = String(!!app.cropping)
  $('record').ariaPressed = String(app.recording)
}

async function files() {
  const list: { name: string; project: string | null }[] = await (await fetch('/api/files')).json()
  const s = $<HTMLSelectElement>('files'), loose = list.filter(f => !f.project), groups = new Map<string, HTMLOptGroupElement>()
  // A file in a project is listed under it, by its own name.
  for (const f of list.filter(f => f.project)) {
    if (!groups.has(f.project!)) groups.set(f.project!, el('optgroup', { label: f.project! }))
    groups.get(f.project!)!.append(new Option(f.name.slice(f.project!.length + 1), f.name))
  }
  s.replaceChildren(...loose.map(f => new Option(f.name, f.name)), ...[...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => g))
  s.value = app.project
}
$('files').onpointerdown = files
$('files').onchange = e => post('/api/open', { name: (e.target as HTMLSelectElement).value }).catch(e => toast(e.message)).finally(() => $('files').blur())
for (const b of document.querySelectorAll<HTMLElement>('[data-new]')) b.onclick = async () => {
  const form = $('newfile').querySelector('form')!
  form.reset()
  ;(form.elements.namedItem('preset') as HTMLSelectElement).value = (await (await fetch('/api/settings')).json()).preset
  $<HTMLDialogElement>('newfile').showModal()
}
$('newfile').addEventListener('close', () => {
  const d = $<HTMLDialogElement>('newfile'), f = new FormData(d.querySelector('form')!)
  const project = newFileProject(), name = String(f.get('name') ?? '')
  if (d.returnValue === 'ok') post('/api/new', { ...Object.fromEntries(f), name: project ? `${project}/${name}` : name }).catch(e => toast(e.message))
  d.returnValue = ''
})

// MARK: making and changing

async function add(kind: string, text?: string) {
  const b = board(); if (!b) return
  pause(); finishTyping()
  const w = b.width, frame = kind === 'frame' ? [w * 0.15, b.height / 2 - w * 0.25, w * 0.7, w * 0.5] : kind === 'text' ? [w * 0.1, b.height / 2 - 100, w * 0.8, 200] : [w / 2 - 200, b.height / 2 - 200, 400, 400]
  const [id] = await commit([{ op: 'add', type: kind, board: b.id, props: { frame, ...(kind === 'text' ? { fontSize: 110, font: 'Space Grotesk', textColor: ink(b), ...(text ? { text } : {}) } : kind === 'frame' ? { fill: ink(b), cornerRadius: 40 } : {}) } }])
  if (!id) return
  select([id])
  const l = selected()[0]
  if (l?.type === 'text' && !text) type(l)
}
/** New words must be readable on the background they land on. */
function ink(b: Board): string {
  const c = (typeof b.background === 'string' ? b.background : b.background.colors[0]!).replace('#', '')
  const n = (i: number) => parseInt(c.length <= 4 ? c[i]! + c[i]! : c.slice(i * 2, i * 2 + 2), 16)
  return n(0) * 0.299 + n(1) * 0.587 + n(2) * 0.114 < 140 ? '#FFFFFF' : '#000000'
}
async function bring(list: File[], at?: [number, number], start = 0) {
  const b = board(); if (!b) return toast('Make a file first')
  for (const f of list) {
    toast(`Adding ${f.name}…`, true)
    const q = new URLSearchParams({ name: f.name, board: b.id, start: String(start), ...(at ? { x: String(Math.round(at[0])), y: String(Math.round(at[1])) } : {}) })
    try {
      const r = await fetch(`/api/import?${q}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: f })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      select([j.id])
    } catch (e) { toast((e as Error).message) }
  }
}
for (const el of document.querySelectorAll<HTMLElement>('[data-add]')) el.onclick = () => add(el.dataset.add!)
$('sound').onclick = () => {
  const b = board(); if (!b) return toast('Make a file first')
  const start = app.time, make = (s: Sound) => { const { name, wav } = makeSound(s, b.duration); bring([new File([wav], name)], undefined, s.sound === 'music' ? 0 : start) }
  const title = (s: string) => s[0]!.toUpperCase() + s.slice(1)
  menu($('sound'), [
    ...Object.keys(MUSIC).map(style => ['music_note', `${title(style)} music`, () => make({ sound: 'music', style })] as [string, string, () => void]),
    null,
    ...Object.keys(EFFECTS).map(sound => ['volume_up', title(sound), () => make({ sound })] as [string, string, () => void]),
  ])
}
$('media').onclick = () => $('pick').click()
$('pick').onchange = () => { const p = $<HTMLInputElement>('pick'); if (p.files?.length) bring([...p.files]).finally(() => { p.value = '' }) }
addEventListener('dragover', e => { e.preventDefault(); if (!topmost()) $('stage').classList.add('drop') })
addEventListener('dragleave', e => { if (!e.relatedTarget) $('stage').classList.remove('drop') })
addEventListener('drop', e => { e.preventDefault(); $('stage').classList.remove('drop'); const dropped = [...e.dataTransfer?.files ?? []], fonts = dropped.filter(isFont); if (fonts.length) addFonts(fonts); const rest = dropped.filter(f => !isFont(f)); if (rest.length && !topmost()) bring(rest, $('stage').contains(e.target as Node) ? aim(e) : undefined) })
const aim = (e: DragEvent) => { const over = boardAt(point(e)); if (over) focus(over.b.id); return point(e) }

actions.duplicate = async () => {
  const ids = await commit(chosenTops().map(l => ({ op: 'duplicate', layer: l.id })))
  if (ids.length) select(ids)
}
/** Split and Freeze act on what is selected, at the playhead. */
async function cut(op: 'split' | 'freeze') {
  pause()
  const b = board(); if (!b) return
  const ls = selected().filter(l => app.time > l.start && app.time < layerEnd(l, b) && (op === 'split' || l.type === 'video'))
  if (!ls.length) return toast(op === 'split' ? 'Select a layer and put the playhead inside it' : 'Select a video and put the playhead inside it')
  const ids = await commit(ls.map(l => ({ op, layer: l.id, time: app.time })))
  if (ids.length) { select(ids); settle() }
}
$('crop').onclick = crop
$('group').onclick = () => actions.group()
actions.group = async () => {
  const b = board(); if (!b) return
  const ls = tops(b, selected().filter(l => l.type !== 'audio'))
  if (!ls.length) return toast('Select what to put in a frame')
  // What a layout or a font has made of them is known only here.
  const parent = ls.every(l => l.parent === ls[0]!.parent) ? ls[0]!.parent : null, r = bounds(ls.map(l => within(seen(l), parent)))
  const ids = await commit([{ op: 'frame', layers: ls.map(l => l.id), time: app.time, props: { frame: [r.x0, r.y0, Math.max(r.x1 - r.x0, 1), Math.max(r.y1 - r.y0, 1)] } }])
  if (ids.length) select(ids)
}
actions.ungroup = async () => {
  const b = board(), fs = selected().filter(l => l.type === 'frame'); if (!b || !fs.length) return
  const inside = b.layers.filter(l => fs.some(f => f.id === l.parent))
  // Out of a layout, each stays where the layout had it.
  const stay = inside.filter(l => fs.some(f => f.id === l.parent && f.layout)).map(l => {
    const f = fs.find(f => f.id === l.parent)!, at = within(seen(l), f.parent)
    return { op: 'set', layer: l.id, time: app.time, props: { center: at.center, size: at.size } }
  })
  await commit([...fs.map(f => ({ op: 'unframe', layer: f.id, time: app.time })), ...stay])
  select(inside.map(l => l.id))
}
$('split').onclick = () => cut('split')
$('freeze').onclick = () => cut('freeze')
actions.crop = crop
let cutting = false
actions.cutout = async l => {
  if (l.cutout) return void commit([{ op: 'set', layer: l.id, props: { cutoutOn: !l.cutoutOn } }])
  if (cutting) return toast('Still removing a background')
  cutting = true
  changed()
  toast('Removing the background…', true)
  try { const { error } = await post('/api/cutout', { layer: l.id }); if (error) toast(error) } catch (e) { toast((e as Error).message) }
  cutting = false
  changed()
}
actions.findBeat = async l => {
  const b = board()!, sound = await media.sound(l.media!), beat = sound && beatIn(sound, heardOf(l, b))?.beat
  if (!beat) return toast(sound ? 'No steady beat in it' : 'There is no sound in it')
  const on = onBoard(beat, l)
  await commit([{ op: 'board', board: b.id, beat: on }])
  toast(`${Math.round(on.bpm * 100) / 100} bpm. Dragging in the timeline snaps to it.`)
}
actions.cutting = () => cutting
/** A plain background is whatever colour is round the edge of the picture. */
actions.backdropOf = async l => {
  const from = l.type === 'video' ? frames.get(l.id) : await media.picture(l).catch(() => undefined)
  if (!from) return null
  const n = 48, c = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!
  c.drawImage(from, 0, 0, n, n)
  const { data } = c.getImageData(0, 0, n, n), edge: number[][] = []
  // The top and the sides: people stand on the bottom edge.
  for (let y = 1; y < n * 0.7; y++) for (let x = 1; x < n - 1; x++) if ((y < 4 || x < 4 || x > n - 5) && data[(y * n + x) * 4 + 3]! > 200) edge.push([...data.slice((y * n + x) * 4, (y * n + x) * 4 + 3)])
  if (edge.length < 20) return null
  return '#' + [0, 1, 2].map(i => edge.map(p => p[i]!).sort((a, b) => a - b)[edge.length >> 1]!.toString(16).padStart(2, '0')).join('').toUpperCase()
}

/** The same layer on every board, to change them all at once. */
actions.alike = () => {
  const l = chosen()[0]
  if (!l) return toast('Select a layer first')
  const ls = alike(l)
  if (ls.length < 2) return toast(`Nothing else is called “${l.name}”`)
  select(ls.map(l => l.id))
  toast(`Selected ${ls.length} layers called “${l.name}”`)
}
actions.remove = () => {
  const ls = chosenTops()
  if (app.key) {
    const { layer, time } = app.key
    app.key = null
    commit([{ op: 'deleteKey', layer, time }])
  } else if (ls.length) {
    app.selection.clear()
    // A locked layer is locked so that it cannot be lost by accident.
    commit(ls.filter(l => !l.locked).map(l => ({ op: 'delete', layer: l.id })))
  }
}

$('start').onclick = () => { pause(); seek(0) }
$('play').onclick = () => (app.playing ? pause() : play())
$('loop').onclick = () => setLoop(!loop)
setLoop(loop)
const showTimeline = (on: boolean) => {
  document.body.classList.toggle('notimeline', !on)
  setIcon($('lower'), on ? 'keyboard_arrow_down' : 'keyboard_arrow_up')
  $('lower').title = $('lower').ariaLabel = keys(`${on ? 'Collapse' : 'Expand'} timeline (⇧⌘\\)`)
  localStorage.setItem('timeline', on ? 'on' : 'off')
  if (!on) $('timeline').scrollTop = 0
}
const toggleTimeline = () => showTimeline(document.body.classList.contains('notimeline'))
$('lower').onclick = toggleTimeline
showTimeline(localStorage.getItem('timeline') !== 'off')
$('record').onclick = () => { app.recording = !app.recording; changed() }
$('undo').onclick = () => post('/api/undo')
$('redo').onclick = () => post('/api/redo')
$('export').onclick = () => {
  const b = board(); if (!b) return
  finishTyping()
  const all = doc()!.boards, when = moves(b) ? ` at ${app.time.toFixed(2)} s` : '', picked = selected().filter(l => l.type !== 'audio')
  menu($('export'), [
    ...(picked.length ? [['download', picked.length === 1 ? `${picked[0]!.name} on its own…` : `The ${picked.length} selected layers…`, () => exportLayers(picked)], null] as ([string, string, () => void] | null)[] : []),
    ['movie', 'Video (MP4)', () => output([[b, {}]])],
    null,
    ['image', `Picture${when} (PNG)`, () => output([[b, { format: 'png', time: app.time }]])],
    ['image', `Picture${when} (JPEG)`, () => output([[b, { format: 'jpg', time: app.time }]])],
    // Another board has no playhead; its last moment is the finished design.
    ...(all.length > 1 ? [['dashboard', `All ${all.length} boards as pictures (PNG)`, () => output(all.map(b => [b, { format: 'png' }]))] as [string, string, () => void]] : []),
  ])
}
async function output(list: [Board, object][]) {
  toast('Exporting…', true)
  const made: string[] = []
  for (const [b, o] of list) {
    const j = await post('/api/export', { board: b.id, ...o }).catch(e => ({ error: e.message }))
    if (j.error) return toast(j.error)
    made.push(j.path)
  }
  toast(made.length === 1 ? `Saved ${made[0]}` : `Saved ${made.length} pictures in ${made[0]!.replace(/[/\\][^/\\]+$/, '')}`)
}

startSpace(() => app.playing ? pause() : play())
addEventListener('keydown', e => {
  // A field being typed in has its own undo, delete and arrows.
  if ((e.target as Element).closest('input:not([type=checkbox], [type=color]), select, textarea, dialog, [contenteditable]')) return
  if (zoomKey(e)) return e.preventDefault()
  const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase()
  const run = (f: () => void) => { e.preventDefault(); f() }
  const arrow = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, [number, number]>)[key]
  if (mod && key === 'z') return run(() => post(e.shiftKey ? '/api/redo' : '/api/undo'))
  if (mod && key === 'o') return run(showFiles)
  if (mod && key === ',') return run(() => showSettings())
  // ⌥ turns the letter into another one.
  if (mod && e.altKey && e.code === 'KeyV') return run(() => attempt(pasteAnimation))
  if (mod && key === 'd') return run(actions.duplicate)
  if (mod && e.altKey && e.code === 'KeyA') return run(actions.alike)
  if (mod && key === 'a') return run(() => select((board()?.layers ?? []).filter(l => !l.locked && l.parent === (selected()[0]?.parent ?? null)).map(l => l.id)))
  if (mod && (key === ']' || key === '[')) return run(() => { commit(chosen().map(l => ({ op: 'order', layer: l.id, to: key === ']' ? 'forward' : 'backward' }))) })
  if (mod && key === 'g') return run(() => e.shiftKey ? actions.ungroup() : actions.group())
  if (mod && (key === '\\' || key === '|')) return run(e.shiftKey ? toggleTimeline : toggleLayers)
  if (mod) return
  if (e.code === 'Space') return spaceDown(e)
  if (key === 'delete' || key === 'backspace') return run(actions.remove)
  if ((key === 'escape' || key === 'enter') && app.cropping) return run(crop)
  if (key === 'c' && !e.repeat) return run(crop)
  if (key === 'l' && !e.repeat) return run(() => setLoop(!loop))
  if (key === 's' && !e.repeat) return run(() => cut('split'))
  if (key === 'f' && !e.repeat) return run(() => cut('freeze'))
  if (key === 'escape') return run(() => select([]))
  if (key === 'enter' && selected()[0]?.type === 'text') return run(() => type(selected()[0]!))
  if (key === ',' || key === '.') return run(() => { pause(); seek(app.time + (key === '.' ? 1 : -1) / 30) })
  if (arrow) return run(() => {
    const n = e.shiftKey ? 10 : 1
    if (app.cropping) return slide(arrow[0] * n, arrow[1] * n)
    commit(chosenTops().filter(l => !l.locked && l.type !== 'audio').flatMap(l => { const [x, y] = now(l).center; return change(l, { center: [x + arrow[0] * n, y + arrow[1] * n] }) }))
  })
  const kind = ({ t: 'text', r: 'rectangle', o: 'ellipse' } as Record<string, string>)[key]
  if (kind && !e.repeat) run(() => add(kind))
})
startEditing(pause, focus)
startClipboard({ pause, remove: () => actions.remove(), goTo: go, bring, write: text => add('text', text) })
startLayers(pause)
startPanes()
startView(() => { draw(); overlay() })
startTimeline({ seek, pause })

const ruler = $('ruler')
const scrub = (e: PointerEvent) => {
  const r = ruler.getBoundingClientRect()
  seek((e.clientX - r.left) / r.width * (board()?.duration ?? 0))
}
ruler.onpointerdown = e => { finishTyping(); pause(); ruler.setPointerCapture(e.pointerId); scrub(e) }
ruler.onpointermove = e => { if (ruler.hasPointerCapture(e.pointerId)) scrub(e) }

// MARK: the server

/** Jobs run one at a time: they share a canvas. */
let queue: Promise<unknown> = Promise.resolve()
/** A file's first board, a little way in. Any file's, so with its own media. */
function thumbnail(name: string): Promise<string> {
  const p = queue.then(async () => {
    const d: Doc = await (await fetch(`/api/doc?${new URLSearchParams({ name })}`)).json()
    const own = new Media(renderer), b = d.boards[0]!
    own.open(name)
    await haveAll([b])
    try { return (await screenshot(renderer, own, b, [b.duration * 0.3], Math.round(360 * Math.min(1, b.width / b.height)))).images[0]! } finally { own.open('') }
  })
  queue = p.catch(() => {})
  return p
}
startFiles(thumbnail, showSettings)
startPhone()
startSettings(() => loadFonts())
/** What jobs draw with: the originals, even where the screen shows light copies. */
let heavy: Media | null = null
function full(): Media {
  if (!media.light) return media
  heavy ??= new Media(renderer)
  heavy.open(media.project)
  return heavy
}
async function job(m: any) {
  try {
    if (m.kind === 'critique') {
      await post(`/api/result/${m.id}`, await critique(m.url, m.hits, m.look, m.footage, m.known, m.sheets, f => toast(`Watching the video: ${Math.round(f * 100)}%`, true)))
      return toast('Watched the video')
    }
    if (m.kind === 'listen') { await post(`/api/result/${m.id}`, await listen(m.url, m.part)); return }
    if (m.kind === 'cutout') {
      const body = await cutOut(m.url)
      await fetch(`/api/result/${m.id}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body })
      return
    }
    if (m.kind === 'ideas') {
      // Drawn in turn with everything else, but thought about for as long as it takes.
      const drawn = queue.then(async () => {
        const out = []
        for (const i of m.ideas) {
          const b = (m.doc as Doc).boards.find(b => b.id === i.board)!
          await haveAll([b])
          out.push({ ...i, picture: (await screenshot(renderer, media, b, [0], 720)).images[0]! })
        }
        return out
      })
      queue = drawn.catch(() => {})
      const ideas = await drawn
      finishTyping(); pause()
      const answer = await chooseIdea(ideas, m.best)
      // Checked before answering: answering is what ends the agent's wait.
      const waiting = await fetch(`/api/waiting/${m.job}`).then(r => r.json()).then(j => !!j.waiting, () => false)
      await post(`/api/result/${m.id}`, answer)
      if (answer.chosen !== undefined || answer.instead !== undefined) {
        const what = answer.chosen !== undefined ? `"${answer.chosen}"` : 'your note'
        toast(waiting ? `Sent ${what} to the agent` : `Saved ${what}. No agent is waiting on it right now: it hears it when it next checks, or tell it in chat that you chose.`, !waiting)
      }
      return
    }
    const b = (m.doc as Doc).boards.find(b => b.id === m.board)!
    await haveAll([b])
    // The server asks a phone only when no computer has the page open. It still draws from the originals.
    const media = full()
    if (m.kind === 'screenshot') {
      await post(`/api/result/${m.id}`, await screenshot(renderer, media, b, m.times, m.width, m))
    } else if (m.kind === 'layer') {
      await post(`/api/result/${m.id}`, await layerPicture(renderer, media, b, m.layer, m))
    } else if (m.kind === 'picture') {
      await fetch(`/api/result/${m.id}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: await picture(renderer, media, b, m.time, m.format, m.scale) })
    } else {
      pause()
      const mp4 = await exportVideo(renderer, media, b, f => toast(`Exporting ${b.name}: ${Math.round(f * 100)}%`, true), m.asMixed)
      await fetch(`/api/result/${m.id}`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: mp4 })
      toast(`Exported ${b.name}`)
    }
  } catch (e) {
    // A WebAssembly trap leaves CanvasKit's heap broken: every later draw fails too, on any board. Start afresh.
    const broken = e instanceof WebAssembly.RuntimeError
    toast(broken ? 'The renderer crashed, so the page is reloading' : String(e))
    await post(`/api/result/${m.id}`, { error: broken ? `${e} (the renderer crashed; the tab is reloading, so try again in a few seconds)` : String(e) }).catch(() => {})
    if (broken) location.reload()
  }
}

const events = new EventSource(phone.matches ? '/api/events?phone' : '/api/events')
// The page this server started with. A restart from outside (the terminal, an agent) left the old page
// running against the new server, its renderer and code both stale; reconnecting to a new one reloads.
let serverStarted = 0
events.onopen = () => {
  fetch('/api/settings').then(r => r.json()).then((s: { started: number }) => {
    if (serverStarted && s.started !== serverStarted) location.reload()
    serverStarted = s.started
  }).catch(() => {})
}
events.onmessage = e => {
  const m = JSON.parse(e.data)
  if (m.type === 'doc') {
    const opened = m.project !== app.project
    if (app.playing) pause()
    if (opened) {
      finishTyping(false)
      app.project = m.project; app.boardID = ''; app.time = 0; app.selection = new Set(); app.key = null; app.cropping = null; app.recording = false
      media.open(m.project)
      frames = new Map(); held.clear(); playheads.clear()
      document.title = m.project ? m.project.slice(m.project.indexOf('/') + 1) : 'Media Stitch Web'
      files()
    }
    document.body.classList.toggle('nofile', !m.doc)
    arrived(m.doc, m.rev, m.tag)
    app.time = Math.min(app.time, board()?.duration ?? 0)
    settle()
    filesChanged(opened)
    if (m.doc) haveAll(m.doc.boards).then(got => { if (got) { remeasure(); changed() } })
    // The page is running and knows what is open: anything still coming shows on the canvas instead.
    document.getElementById('boot')?.remove()
    if (m.note) toast(m.note)
  } else if (m.type === 'say') {
    toast(m.text, m.stay)
  } else if (m.type === 'job') {
    // This one draws nothing, and may have a download to wait for.
    if (m.kind === 'cutout' || m.kind === 'ideas') job(m)
    else queue = queue.then(() => job(m))
  }
}
