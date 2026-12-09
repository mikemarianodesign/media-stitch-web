// Screenshots and MP4s, drawn by the same renderer as the canvas.

import type { Surface } from 'canvaskit-wasm'
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec } from 'mediabunny'
import { master } from '../core/critique.ts'
import { FPS, ancestors, childIndex, isVisible, layerEnd, shownMedia, type Board, type Layer } from '../core/model.ts'
import { scene, toWorld } from '../core/frames.ts'
import { bounds, tilted } from '../core/geometry.ts'
import type { Assets, Renderer } from '../render/skia.ts'
import type { Media } from './media.ts'

const canvas = document.createElement('canvas')
let surface: Surface | null = null

function sized(r: Renderer, w: number, h: number): Surface {
  if (surface && canvas.width === w && canvas.height === h) return surface
  surface?.delete()
  canvas.width = w; canvas.height = h
  surface = r.ck.MakeWebGLCanvasSurface(canvas)
  if (!surface) throw new Error('This browser could not make a WebGL canvas')
  return surface
}

/** One picture each, or all on one sheet; and what colour some points are. */
export async function screenshot(r: Renderer, media: Media, board: Board, times: number[], width: number, o: { sheet?: boolean; colors?: [number, number][] } = {}) {
  await media.loadImages(board)
  const scale = Math.min(width / board.width, 1), w = Math.round(board.width * scale), h = Math.round(board.height * scale)
  const images: string[] = [], colors: string[][] = [], across = Math.min(times.length, w > h ? 4 : 6), label = 18, gap = 5
  const tiles = o.sheet ? flat((w + gap) * across - gap, Math.ceil(times.length / across) * (h + label)) : null, whole = o.colors?.length ? flat(w, h) : null
  if (tiles) { tiles.fillStyle = '#111'; tiles.fillRect(0, 0, tiles.canvas.width, tiles.canvas.height); tiles.fillStyle = '#ccc'; tiles.font = '12px sans-serif' }
  for (const [i, t] of times.entries()) {
    const frames = await media.framesAt(board, t)
    r.drawBoard(sized(r, w, h), board, t, media.assets(frames), scale)
    if (tiles) {
      const x = i % across * (w + gap), y = Math.floor(i / across) * (h + label)
      tiles.drawImage(canvas, x, y)
      tiles.fillText(`${Number(t.toFixed(2))}s`, x + 4, y + h + 13)
    } else images.push(jpeg(canvas))
    if (whole) {
      whole.drawImage(canvas, 0, 0)
      colors.push(o.colors!.map(([x, y]) => {
        // The average of a few pixels: footage is never quite one colour.
        const n = 5, px = whole.getImageData(Math.max(0, Math.min(w - n, Math.round(x * scale) - 2)), Math.max(0, Math.min(h - n, Math.round(y * scale) - 2)), n, n).data
        return '#' + [0, 1, 2].map(c => { let s = 0; for (let k = c; k < px.length; k += 4) s += px[k]!; return Math.round(s / n / n).toString(16).padStart(2, '0') }).join('')
      }))
    }
  }
  if (tiles) images.push(jpeg(tiles.canvas))
  return { images, colors, warnings: warnings(r, board, times) }
}
const jpeg = (c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.85).split(',')[1]!
function flat(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return c.getContext('2d', { willReadFrequently: true })!
}

/** One moment, as a file. */
export async function picture(r: Renderer, media: Media, board: Board, t: number, format: 'png' | 'jpg', scale: number): Promise<Blob> {
  await media.loadImages(board)
  const frames = await media.framesAt(board, t)
  r.drawBoard(sized(r, Math.round(board.width * scale), Math.round(board.height * scale)), board, t, media.assets(frames), scale)
  const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, format === 'png' ? 'image/png' : 'image/jpeg', 0.95))
  if (!blob) throw new Error('This browser could not make the picture')
  return blob
}

/** The most pixels an exported layer has on its long side. Browsers will not make a canvas much bigger. */
export const LARGEST = 8192

export interface LayerOut { format: 'png' | 'jpg'; time: number; scale?: number; width?: number; padding?: number }

/** One layer and what is inside it, on its own: cropped to it, on nothing, as big as asked. */
export async function layerPicture(r: Renderer, media: Media, board: Board, id: string, o: LayerOut): Promise<{ data: string; size: [number, number]; notes: string[] }> {
  const raw = board.layers.find(l => l.id === id)
  if (!raw) throw new Error(`No layer ${id}`)
  if (raw.type === 'audio') throw new Error(`${raw.name} is a sound`)
  // A moment it is on screen: the one asked for, or the nearest.
  const end = layerEnd(raw, board), t = Math.min(Math.max(o.time, raw.start), Math.max(raw.start, end - 1 / FPS))
  const all = scene(board, t, r.textSize), get = (x: string) => all.get(x), kids = childIndex(board.layers)
  const inside: Layer[] = []
  for (const stack = [...kids.get(id) ?? []]; stack.length;) { const l = stack.pop()!; inside.push(l); stack.push(...kids.get(l.id) ?? []) }
  // Where it is on the board, its frames' moves and turns taken in, then everything measured from the box round it all.
  const top = { ...toWorld(all.get(id)!, raw.parent, get), outer: undefined }
  const world = [top, ...inside.filter(l => isVisible(l, board, t)).map(l => ({ ...toWorld(all.get(l.id)!, l.parent, get), outer: undefined }))]
  // Room for what spills past a box: blur, a shadow, a border.
  const spill = Math.max(0, ...[all.get(id)!, ...inside.map(l => all.get(l.id)!)].map(l => l.blur * 3 + (l.shadow ? l.shadow.blur * 1.5 + Math.max(Math.abs(l.shadow.x), Math.abs(l.shadow.y)) : 0) + (l.stroke?.width ?? 0)))
  const pad = Math.max(0, o.padding ?? 0) + spill, box = bounds(world)
  const x0 = box.x0 - pad, y0 = box.y0 - pad, w = box.x1 - box.x0 + pad * 2, h = box.y1 - box.y0 + pad * 2
  if (!(w > 0 && h > 0)) throw new Error(`${raw.name} has no size`)
  const notes: string[] = []
  let k = o.width ? o.width / w : o.scale ?? 1
  if (Math.max(w, h) * k > LARGEST) { k = LARGEST / Math.max(w, h); notes.push(`${raw.name} was made ${Math.round(w * k)}×${Math.round(h * k)}, the largest a browser will draw`) }
  // A board just big enough, with the layer at its top and as it is at this moment, keyframes settled.
  const alone: Board = { ...board, width: w, height: h, layers: [{ ...all.get(id)!, ...top, center: [top.center[0] - x0, top.center[1] - y0], parent: null, hidden: false, keys: [] }, ...inside] }
  await media.loadImages(alone)
  const frames = await media.framesAt(alone, t), base = media.assets(frames)
  // Every picture as sharp as it is drawn: an SVG drawn again at that size, and a word if a photo has fewer pixels than asked for.
  const sharp = new Map<string, Awaited<ReturnType<Media['sharp']>>>()
  const scaleOf = new Map([[id, top.scale], ...inside.map(l => [l.id, toWorld(all.get(l.id)!, l.parent, get).scale] as const)])
  for (const [lid, scale] of scaleOf) {
    const l = all.get(lid)!, file = l.type === 'image' ? shownMedia(l) : null
    if (!file) continue
    const [nw, nh] = await media.natural(file).catch(() => [0, 0])
    if (!nw || !nh) continue
    // Source pixels to export pixels, as the renderer fits or fills the box with the part of the picture kept.
    const iw = nw * l.crop[2], ih = nh * l.crop[3], fit = l.sizing === 'fit' ? Math.min(l.size[0] / iw, l.size[1] / ih) : Math.max(l.size[0] / iw, l.size[1] / ih)
    const ratio = fit * Math.abs(scale || 1) * k
    if (file.toLowerCase().endsWith('.svg')) {
      const need = Math.ceil(Math.max(nw, nh) * ratio)
      if (need > 2048 && !sharp.has(file)) sharp.set(file, await media.sharp(file, Math.min(need, LARGEST)))
    } else if (ratio > 1.05) notes.push(`${l.name} is a ${nw}×${nh} picture drawn ${ratio.toFixed(1)}× bigger, so it will look soft. Export it smaller, or use a bigger file or an SVG.`)
  }
  const assets: Assets = { image: l => sharp.get(shownMedia(l) ?? '') ?? base.image(l), frame: base.frame }
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k))
  r.drawBoard(sized(r, W, H), alone, t, assets, k, null, undefined, false, o.format === 'png')
  for (const img of sharp.values()) img.delete()
  // JPEG has no clear, so it goes on white.
  let out: HTMLCanvasElement = canvas
  if (o.format === 'jpg') { const c = flat(W, H); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.drawImage(canvas, 0, 0); out = c.canvas }
  const blob = await new Promise<Blob | null>(ok => out.toBlob(ok, o.format === 'png' ? 'image/png' : 'image/jpeg', 0.95))
  if (!blob) throw new Error('This browser could not make the picture')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { data: btoa(bin), size: [W, H], notes }
}

/** What a picture may not make obvious: words bigger than their box, and fonts that are not here. */
function warnings(r: Renderer, board: Board, times: number[]): string[] {
  const out = new Set<string>()
  // Words that swell as they land are at their widest on the first frame anyone sees of them.
  const lands = board.layers.filter(l => l.type === 'text').map(l => Math.max(l.start, ...ancestors(board, l).map(f => f.start)))
  for (const t of new Set([...times, ...lands])) {
    const all = scene(board, t, r.textSize)
    for (const raw of board.layers) {
      if (raw.type !== 'text' || raw.hidden || !isVisible(raw, board, t)) continue
      const l = all.get(raw.id)!, w = toWorld(l, raw.parent, id => all.get(id)), half = r.measure(l).width * w.scale / 2
      if ([raw, ...ancestors(board, raw)].some(x => all.get(x.id)!.opacity < 0.3 || tilted(all.get(x.id)!)) || half < 1 || l.fontSize * w.scale < 40) continue
      const shift = l.align === 'center' ? 0 : (l.align === 'left' ? -1 : 1) * (l.size[0] * w.scale / 2 - half), left = w.center[0] + shift - half, right = w.center[0] + shift + half
      // Sliding past one edge is meant; both at once is too big, and so is a little over the side.
      const out1 = -left, out2 = right - board.width
      if ((out1 > 0 && out2 > 0) || (Math.max(out1, out2) > 0 && Math.max(out1, out2) < board.width * 0.08)) out.add(`"${l.name}" (${l.id}) runs off the side of the board at ${Number(t.toFixed(2))}s`)
    }
  }
  for (const t of times) { const all = scene(board, t, r.textSize); for (const raw of board.layers) {
    if (raw.type !== 'text' || !isVisible(raw, board, t)) continue
    const l = all.get(raw.id)!, m = r.measure(l)
    if (l.opacity < 0.05) continue
    if (m.height > l.size[1] * 1.1 + 1) out.add(`"${l.name}" (${l.id}) is ${Math.round(m.height)} tall in a ${Math.round(l.size[1])} box`)
    if (!r.families.has(l.font)) out.add(`font "${l.font}" is not available; "${l.name}" is drawn in Inter`)
  } }
  return [...out]
}

export async function exportVideo(r: Renderer, media: Media, board: Board, progress: (f: number) => void, asMixed = false): Promise<ArrayBuffer> {
  await media.loadImages(board)
  // H.264 needs even sides.
  const w = board.width & ~1, h = board.height & ~1
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h })
  if (!codec) throw new Error('This browser cannot encode video; use Chrome or Edge')
  const s = sized(r, w, h)
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const video = new CanvasSource(canvas, { codec, quality: new Quality('high'), keyFrameInterval: 2 })
  output.addVideoTrack(video, { frameRate: FPS })

  const mix = await mixdown(media, board)
  if (mix && !asMixed) master(Array.from({ length: mix.numberOfChannels }, (_, i) => mix.getChannelData(i)))
  const audioCodec = mix && await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 })
  const audio = audioCodec ? new AudioBufferSource({ codec: audioCodec, quality: new Quality('high') }) : null
  if (audio) output.addAudioTrack(audio)
  try {
    await output.start()
    // The writer interleaves its tracks, so the sound goes in alongside the picture, never after it.
    const sound = audio?.add(mix!).then(() => audio.close())
    sound?.catch(() => {})
    const total = Math.round(board.duration * FPS)
    for await (const { n, t, frames } of media.sequence(board)) {
      r.drawBoard(s, board, t, media.assets(frames), 1)
      await video.add(t, 1 / FPS)
      if (n % 10 === 0) progress(n / total)
    }
    video.close()
    await sound
    await output.finalize()
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  }
  return output.target.buffer!
}

async function mixdown(media: Media, board: Board): Promise<AudioBuffer | null> {
  const ctx = new OfflineAudioContext(2, Math.ceil(board.duration * 48000), 48000)
  const nodes = await media.schedule(ctx, board, 0, () => 0)
  return nodes.length ? ctx.startRendering() : null
}
