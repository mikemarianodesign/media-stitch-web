import CanvasKitInit, { type CanvasKit, type Surface } from 'canvaskit-wasm'
import wasm from 'canvaskit-wasm/bin/canvaskit.wasm?url'
import { quantize } from '../core/keyframes.ts'
import { isVisible, layerEnd, sourceTime, type Board, type Doc } from '../core/model.ts'
import { Renderer } from '../render/skia.ts'
import { Media, clips } from './media.ts'
import { exportVideo, screenshot } from './output.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const ck: CanvasKit = await CanvasKitInit({ locateFile: () => wasm })
const renderer = new Renderer(ck)
const media = new Media(renderer)
await Promise.all(((await (await fetch('/api/fonts')).json()) as { family: string; url: string }[])
  .map(async f => renderer.addFont(f.family, await (await fetch(f.url)).arrayBuffer())))

let doc: Doc | null = null
let boardID = ''
let time = 0
let frames = new Map<string, HTMLCanvasElement | OffscreenCanvas>()
const board = (): Board | undefined => doc?.boards.find(b => b.id === boardID) ?? doc?.boards[0]

// MARK: canvas

const canvas = $<HTMLCanvasElement>('canvas')
let surface: Surface | null = null
let scale = 1

function fit() {
  const b = board(); if (!b) return
  const box = $('stage').getBoundingClientRect()
  const k = Math.max(Math.min((box.width - 40) / b.width, (box.height - 40) / b.height), 0.02)
  const w = Math.max(Math.round(b.width * k * devicePixelRatio), 1), h = Math.max(Math.round(b.height * k * devicePixelRatio), 1)
  if (!surface || canvas.width !== w || canvas.height !== h) {
    surface?.delete()
    canvas.width = w; canvas.height = h
    surface = ck.MakeWebGLCanvasSurface(canvas)
  }
  canvas.style.width = w / devicePixelRatio + 'px'
  scale = w / b.width
  draw()
}
function draw() {
  const b = board()
  if (b && surface) renderer.drawBoard(surface, b, time, media.assets(frames), scale)
  if (b) {
    $('clock').textContent = `${time.toFixed(2)} / ${b.duration.toFixed(2)} s`
    $('head').style.left = time / b.duration * 100 + '%'
  }
}
new ResizeObserver(fit).observe($('stage'))

/** A scrub replaces its own earlier request; only the newest moment is decoded. */
let wanted = -1, decoding = false
async function settle() {
  wanted = time
  if (decoding) return
  decoding = true
  try {
    for (let t = NaN; t !== wanted && !playing;) {
      t = wanted
      const b = board(); if (!b) break
      await media.loadImages(b)
      const f = await media.framesAt(b, t, 1280)
      if (playing) break
      frames = f
      draw()
    }
  } catch (e) { toast(String(e)) } finally { decoding = false }
}
function seek(t: number) {
  const b = board(); if (!b) return
  time = quantize(Math.min(Math.max(t, 0), b.duration))
  draw(); settle()
}

// MARK: playing

let playing = false
let run = 0
let audio: AudioContext | null = null
let nodes: AudioBufferSourceNode[] = []

async function play() {
  const b = board(); if (!b || playing) return
  playing = true
  const mine = ++run
  $('play').textContent = 'Pause'
  if (time >= b.duration - 0.05) time = 0
  audio ??= new AudioContext()
  await audio.resume()
  await media.loadImages(b)
  nodes = await media.schedule(audio, b, time, () => audio!.currentTime + 0.05)
  if (mine !== run) { for (const n of nodes) n.stop(); return }
  const t0 = audio.currentTime + 0.05 - time
  for (const l of clips(b)) pump(b, l.id, mine)
  const tick = () => {
    if (mine !== run) return
    const t = audio!.currentTime - t0
    if (t >= b.duration) { pause(); seek(0); return }
    time = Math.max(t, 0)
    draw()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** One clip, decoded forwards and shown against the playhead. Frames that are already late are skipped. */
async function pump(b: Board, id: string, mine: number) {
  const l = b.layers.find(l => l.id === id)!
  const wait = () => new Promise(requestAnimationFrame)
  while (mine === run && time < l.start - 0.2) await wait()
  if (mine !== run || time >= layerEnd(l, b)) return
  const it = (await media.sink(l, 1280)).canvases(sourceTime(l, Math.max(time, l.start)))
  for await (const f of it) {
    while (mine === run && f.timestamp > l.trimStart + (time - l.start) * l.speed) await wait()
    if (mine !== run || time >= layerEnd(l, b)) break
    if (f.timestamp + f.duration >= sourceTime(l, time) - 0.1 && isVisible(l, b, time)) frames.set(id, f.canvas)
  }
}
function pause() {
  if (!playing) return
  playing = false; run++
  for (const n of nodes) { try { n.stop() } catch { /* not started */ } }
  nodes = []
  $('play').textContent = 'Play'
  seek(time)
}

// MARK: panel

function panel() {
  const b = board(); if (!doc || !b) return
  $('file').textContent = doc.name
  document.title = doc.name
  $('boards').replaceChildren(...(doc.boards.length < 2 ? [] : doc.boards.map(x => {
    const el = document.createElement('button')
    el.textContent = x.name
    el.ariaPressed = String(x === b)
    el.onclick = () => { pause(); boardID = x.id; time = 0; panel(); fit(); settle() }
    return el
  })))
  // Topmost layer first, as layers lists read.
  $('rows').replaceChildren(...b.layers.toReversed().map(l => {
    const row = document.createElement('div'), name = document.createElement('span'), track = document.createElement('div'), bar = document.createElement('div')
    row.className = 'row'; track.className = 'track'; bar.className = `bar ${l.type}`
    name.textContent = name.title = l.name
    const x = (t: number) => Math.min(t / b.duration, 1) * 100 + '%'
    bar.style.left = x(l.start); bar.style.width = `calc(${x(layerEnd(l, b))} - ${x(l.start)})`
    track.append(bar, ...l.keys.map(k => { const d = document.createElement('i'); d.className = 'key'; d.style.left = x(k.time); return d }))
    row.append(name, track)
    return row
  }))
}

let toastTimer = 0
function toast(text: string, stay = false) {
  const el = $('toast')
  el.textContent = text; el.hidden = false
  clearTimeout(toastTimer)
  if (!stay) toastTimer = window.setTimeout(() => { el.hidden = true }, 4000)
}

const post = (path: string, body: unknown = {}) =>
  fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

$('play').onclick = () => (playing ? pause() : play())
$('undo').onclick = () => post('/api/undo')
$('export').onclick = async () => {
  const b = board(); if (!b) return
  toast('Exporting…', true)
  const r = await post('/api/export', { board: b.id })
  const j = await r.json()
  toast(j.error ?? `Saved ${j.path}`)
}
$('connect').textContent = `claude mcp add --transport http media-stitch-web ${location.origin}/mcp`
$('connect').onclick = () => navigator.clipboard.writeText($('connect').textContent!).then(() => toast('Copied'))
addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) playing ? pause() : play() }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); post('/api/undo') }
})
const ruler = $('ruler')
const scrub = (e: PointerEvent) => {
  const r = ruler.getBoundingClientRect()
  seek((e.clientX - r.left) / r.width * (board()?.duration ?? 0))
}
ruler.onpointerdown = e => { pause(); ruler.setPointerCapture(e.pointerId); scrub(e) }
ruler.onpointermove = e => { if (ruler.hasPointerCapture(e.pointerId)) scrub(e) }

// MARK: the server

/** Jobs run one at a time: they share a canvas. */
let queue: Promise<unknown> = Promise.resolve()
async function job(m: any) {
  const b = (m.doc as Doc).boards.find(b => b.id === m.board)!
  try {
    if (m.kind === 'screenshot') {
      await post(`/api/result/${m.id}`, await screenshot(renderer, media, b, m.times, m.width))
    } else {
      pause()
      const mp4 = await exportVideo(renderer, media, b, f => toast(`Exporting ${b.name}: ${Math.round(f * 100)}%`, true))
      await fetch(`/api/result/${m.id}`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: mp4 })
      toast(`Exported ${b.name}`)
    }
  } catch (e) {
    toast(String(e))
    await post(`/api/result/${m.id}`, { error: String(e) })
  }
}

const events = new EventSource('/api/events')
events.onmessage = e => {
  const m = JSON.parse(e.data)
  if (m.type === 'doc') {
    const opened = m.doc && m.project !== media.project
    if (playing) pause()
    doc = m.doc
    if (opened) { media.open(m.project); boardID = ''; time = 0; frames = new Map() }
    time = Math.min(time, board()?.duration ?? 0)
    panel(); fit(); settle()
    if (m.note) toast(m.note)
  } else if (m.type === 'job') {
    queue = queue.then(() => job(m))
  }
}
