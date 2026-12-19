// Pictures, clips and sound for the open file, by media filename.

import type { Image } from 'canvaskit-wasm'
import { ALL_FORMATS, CanvasSink, Input, UrlSource, type InputVideoTrack } from 'mediabunny'
import { FPS, ancestors, shownMedia, isVisible, layerEnd, pictureTime, type Board, type Layer } from '../core/model.ts'
import type { Assets, Renderer } from '../render/skia.ts'
import { premultipliedImage } from '../render/pixels.ts'
import { busy } from './ui.ts'

type Frame = HTMLCanvasElement | OffscreenCanvas
/** A vector's long side, in pixels, on the canvas and in screenshots: never less, never more. */
const SVG_SMALLEST = 256, SVG_LARGEST = 2048
/** Pixels per board point a picture is drawn ready for: a 2x screenshot, and room to zoom in. */
const ZOOM = 4
/** Bytes of decoded pictures (with mipmaps) kept before the least recently used go: a quarter of the 4 GB heap. */
const BUDGET = 1 << 30
const url = (file: string, project: string) => `/media/${encodeURIComponent(project)}/${encodeURIComponent(file)}`
const VIDEO = /\.(mp4|m4v|mov|webm)$/i

/** Not decode(): that waits for the page to be drawn, so in a hidden tab it never ends. */
const element = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const el = new window.Image()
  el.onload = () => ok(el)
  el.onerror = () => fail(new Error(`${src} could not be opened`))
  el.src = src
})

export class Media {
  project = ''
  /** On a phone: videos (picture and sound) come as the server's light copies. Never for an export. */
  readonly light: boolean
  private renderer: Renderer
  private images = new Map<string, Promise<Image>>()
  private loaded = new Map<string, Image>()
  /** The pixels across each loaded picture's long side, and when a board last asked for it: to size and evict by. */
  private side = new Map<string, number>()
  private used = new Map<string, number>()
  private tracks = new Map<string, Promise<InputVideoTrack>>()
  private sounds = new Map<string, Promise<AudioBuffer | null>>()

  constructor(renderer: Renderer, light = false) { this.renderer = renderer; this.light = light }
  private clip(file: string) { return url(file, this.project) + (this.light && VIDEO.test(file) ? '?preview' : '') }

  open(project: string) {
    if (project === this.project) return
    this.project = project
    for (const i of this.loaded.values()) i.delete()
    for (const m of [this.images, this.loaded, this.tracks, this.sounds, this.side, this.used]) m.clear()
  }

  /**
   * `need` is the long side, in pixels, the largest layer showing it wants. A vector is drawn that large
   * (it would go soft at its tiny declared size) and drawn again if a layer later wants it larger. It used
   * to be drawn at 2048 whatever its size: 21 MB with mipmaps, so 373 icons on review sheets came to 8 GB,
   * twice CanvasKit's 4 GB heap, and the renderer broke for good ("null function", then "memory access out
   * of bounds" on every board). Exports past 2048 draw their own: see `sharp`.
   */
  private loadImage(file: string, need = SVG_LARGEST): Promise<Image> {
    const svg = file.toLowerCase().endsWith('.svg')
    const want = svg ? Math.min(SVG_LARGEST, Math.max(SVG_SMALLEST, Math.ceil(need))) : 0
    let p = this.images.get(file)
    if (p && svg && want > (this.side.get(file) ?? Infinity)) p = undefined
    if (!p) {
      const was = this.loaded.get(file)
      p = (async () => {
        const el = await element(url(file, this.project))
        const k = svg ? want / Math.max(el.naturalWidth, el.naturalHeight) : 1
        const img = this.pixels(el, el.naturalWidth * k, el.naturalHeight * k)
        // The smaller one it replaces goes now: nothing holds an Image across an await, drawing looks it up.
        if (was && this.loaded.get(file) === was) was.delete()
        this.loaded.set(file, img)
        this.side.set(file, Math.max(img.width(), img.height()))
        return img
      })()
      this.images.set(file, p)
      // Something that went wrong once may not again.
      p.catch(() => { if (this.images.get(file) === p) this.images.delete(file) })
    }
    return p
  }

  /** As the browser has it, to read colours off. */
  async picture(l: Layer): Promise<HTMLImageElement> {
    return element(url(l.media!, this.project))
  }

  private track(file: string): Promise<InputVideoTrack> {
    let p = this.tracks.get(file)
    if (!p) {
      p = busy('Preparing video', new Input({ formats: ALL_FORMATS, source: new UrlSource(new URL(this.clip(file), location.href)) })
        .getPrimaryVideoTrack().then(t => t ?? Promise.reject(new Error(`${file} has no picture`))))
      this.tracks.set(file, p)
    }
    return p
  }

  sound(file: string): Promise<AudioBuffer | null> {
    let p = this.sounds.get(file)
    if (!p) {
      p = fetch(this.clip(file)).then(r => r.arrayBuffer())
        .then(b => new OfflineAudioContext(2, 1, 48000).decodeAudioData(b)).catch(() => null)
      this.sounds.set(file, p)
    }
    return p
  }

  async loadImages(board: Board) {
    // The largest any layer on the board draws each file, at the zoom a screenshot or a close look needs.
    const need = new Map<string, number>()
    for (const l of board.layers) {
      const file = l.type === 'image' && shownMedia(l)
      if (file) need.set(file, Math.max(need.get(file) ?? 0, Math.max(l.size[0], l.size[1]) * ZOOM))
    }
    const now = performance.now()
    for (const file of need.keys()) this.used.set(file, now)
    await Promise.all([...need].map(([file, n]) => this.loadImage(file, n).catch(() => {})))
    this.evict(new Set(need.keys()))
  }

  /** Over budget, the pictures boards asked for longest ago go first; never the ones `keep` names. */
  private evict(keep: Set<string>) {
    const bytes = (i: Image) => i.width() * i.height() * 4 * 4 / 3
    let total = 0
    for (const i of this.loaded.values()) total += bytes(i)
    if (total <= BUDGET) return
    for (const file of [...this.loaded.keys()].sort((a, b) => (this.used.get(a) ?? 0) - (this.used.get(b) ?? 0))) {
      if (total <= BUDGET) break
      if (keep.has(file)) continue
      const img = this.loaded.get(file)!
      total -= bytes(img)
      img.delete()
      for (const m of [this.loaded, this.images, this.side, this.used]) m.delete(file)
    }
  }

  /** An SVG drawn at as many pixels as an export needs, rather than the 2048 the canvas uses. Not kept: it is for one export. */
  async sharp(file: string, longSide: number): Promise<Image> {
    const el = await element(url(file, this.project)), k = longSide / Math.max(el.naturalWidth, el.naturalHeight)
    return this.pixels(el, el.naturalWidth * k, el.naturalHeight * k)
  }
  /** Drawn at this size and handed over premultiplied: see `premultipliedImage`. */
  private pixels(el: HTMLImageElement, width: number, height: number): Image {
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height))
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(el, 0, 0, w, h)
    return premultipliedImage(this.renderer.ck, g.getImageData(0, 0, w, h).data, w, h)
  }
  /** A picture file's own size in pixels: for an SVG, the size it declares. */
  async natural(file: string): Promise<[number, number]> {
    const el = await element(url(file, this.project))
    return [el.naturalWidth, el.naturalHeight]
  }

  assets(frames: Map<string, Frame>): Assets {
    return { image: l => this.loaded.get(shownMedia(l) ?? '') ?? this.loaded.get(l.media ?? ''), frame: l => frames.get(l.id) }
  }

  /** Exact frames for one moment: for a screenshot, or a paused playhead. */
  async framesAt(board: Board, t: number, maxSide?: number): Promise<Map<string, Frame>> {
    const out = new Map<string, Frame>()
    await Promise.all(clips(board).filter(l => isVisible(l, board, t)).map(async l => {
      const sink = await this.sink(l, maxSide)
      const f = await sink.getCanvas(pictureTime(l, t))
      if (f) out.set(l.id, f.canvas)
    }))
    return out
  }

  /** Every frame of every clip, forwards, decoding each only once. */
  async *sequence(board: Board): AsyncGenerator<{ n: number; t: number; frames: Map<string, Frame> }> {
    const total = Math.round(board.duration * FPS)
    // A computer can only decode so many videos at once, so each is opened when it appears and closed when it has gone.
    const readers = clips(board).map(l => {
      const wanted: number[] = []
      for (let n = 0; n < total; n++) if (isVisible(l, board, n / FPS)) wanted.push(n)
      return { l, wanted: new Set(wanted), end: wanted.at(-1) ?? -1, it: undefined as ReturnType<CanvasSink['canvasesAtTimestamps']> | undefined, last: undefined as Frame | undefined }
    })
    try {
      for (let n = 0; n < total; n++) {
        const t = n / FPS, frames = new Map<string, Frame>()
        for (const r of readers) {
          if (!r.wanted.has(n)) continue
          r.it ??= (await this.sink(r.l)).canvasesAtTimestamps([...r.wanted].map(n => pictureTime(r.l, n / FPS)))
          const next = await r.it.next().catch(e => { throw new Error(`${r.l.name} (${r.l.media}) at ${t.toFixed(2)} s: ${e.message}`) })
          if (!next.done && next.value) r.last = next.value.canvas
          if (r.last) frames.set(r.l.id, r.last)
        }
        yield { n, t, frames }
        for (const r of readers) if (r.it && n >= r.end) { await r.it.return(); r.it = undefined }
      }
    } finally {
      for (const r of readers) await r.it?.return()
    }
  }

  async sink(l: Layer, maxSide?: number): Promise<CanvasSink> {
    const track = await this.track(l.media!)
    const alpha = await track.canBeTransparent()
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight()
    if (!maxSide || Math.max(w, h) <= maxSide) return new CanvasSink(track, { alpha, poolSize: 3 })
    return new CanvasSink(track, w > h ? { alpha, poolSize: 3, width: maxSide } : { alpha, poolSize: 3, height: maxSide })
  }

  /** Put the board's sound on an audio context, starting from board time `from` at context time `at`. */
  async schedule(ctx: BaseAudioContext, board: Board, from: number, at: () => number): Promise<AudioBufferSourceNode[]> {
    const { valueAt } = await import('../core/keyframes.ts')
    const parts = await Promise.all(board.layers
      .filter(l => (l.type === 'video' || l.type === 'audio') && l.media && !l.muted && !hidden(board, l) && l.freezeAt === null)
      .map(async l => ({ l, buffer: await this.sound(l.media!) })))
    const t0 = at(), nodes: AudioBufferSourceNode[] = []
    for (const { l, buffer } of parts) {
      const end = layerEnd(l, board), begin = Math.max(from, l.start)
      if (!buffer || begin >= end) continue
      const node = ctx.createBufferSource(), gain = ctx.createGain()
      node.buffer = buffer
      node.playbackRate.value = l.speed
      // The level is sampled, not ramped between keys, so a fade follows its own easing.
      gain.gain.setValueAtTime(valueAt(l, 'volume', begin), t0 + begin - from)
      if (l.keys.some(k => k.values.volume !== undefined))
        for (let t = begin; t < end; t += 1 / FPS) gain.gain.linearRampToValueAtTime(valueAt(l, 'volume', t), t0 + t - from)
      node.connect(gain).connect(ctx.destination)
      node.start(t0 + begin - from, l.trimStart + (begin - l.start) * l.speed, (end - begin) * l.speed)
      nodes.push(node)
    }
    return nodes
  }
}

export const clips = (b: Board) => b.layers.filter(l => l.type === 'video' && l.media && !hidden(b, l))
const hidden = (b: Board, l: Layer) => l.hidden || ancestors(b, l).some(f => f.hidden)
