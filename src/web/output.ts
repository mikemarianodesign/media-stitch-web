// Screenshots and MP4s, drawn by the same renderer as the canvas.

import type { Surface } from 'canvaskit-wasm'
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec } from 'mediabunny'
import { master } from '../core/critique.ts'
import { FPS, ancestors, isVisible, type Board } from '../core/model.ts'
import { scene, toWorld } from '../core/frames.ts'
import { tilted } from '../core/geometry.ts'
import type { Renderer } from '../render/skia.ts'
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
