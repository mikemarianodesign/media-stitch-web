// Watch a finished video and lay it out as sheets, for an agent to judge.

import { ALL_FORMATS, Input, UrlSource, VideoSampleSink } from 'mediabunny'
import { RATE, Watcher, attacks, findings, heard, loudness, swells, type Made } from '../core/critique.ts'

/** A closer look at part of it: frames across from-to, and the frames around each of times. */
export interface Look { from?: number; to?: number; times?: number[]; grid?: boolean }
export const SHEETS = ['contact', 'phone', 'cuts', 'moves'] as const

export async function critique(address: string, hits: number[], look: Look | null, footage: boolean, known: Made | null, wanted: readonly string[], progress: (f: number) => void) {
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(new URL(address, location.href)) })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('That file has no picture')
    const sink = new VideoSampleSink(track), begin = await track.getFirstTimestamp()
    const width = await track.getDisplayWidth(), height = await track.getDisplayHeight()
    const duration = await track.computeDuration() - begin
    if (duration > 300 && !look) throw new Error('That is over five minutes; this is for short videos. Give from and to for part of it')

    const tall = height > width, last = Math.max(0, duration - 1 / RATE), within = (t: number) => Math.max(0, Math.min(t, last))
    /** As many frames, evenly from one moment to another; never the same one twice. */
    const spread = (a: number, b: number, most: number, least = 1) => { const n = Math.max(least, Math.min(most, Math.round((b - a) * RATE) + 1)); return Array.from({ length: n }, (_, i) => within(Math.round((a + (b - a) * i / Math.max(n - 1, 1)) * RATE) / RATE)) }
    const images: { name: string; data: string }[] = []
    const sheet = async (name: string, at: number[], tile: number, columns: number, marked?: number) => {
      const h = Math.round(tile * height / width), label = 18, gap = 5
      const c = context((tile + gap) * Math.min(columns, at.length) - gap, Math.ceil(at.length / columns) * (h + label))
      c.fillStyle = '#111'; c.fillRect(0, 0, c.canvas.width, c.canvas.height)
      c.font = '12px sans-serif'; c.strokeStyle = '#ff3b30'; c.lineWidth = 3
      let i = 0
      for await (const f of sink.samplesAtTimestamps(at.map(t => begin + t + 0.5 / RATE))) {
        const x = i % columns * (tile + gap), y = Math.floor(i / columns) * (h + label)
        if (f) { f.draw(c, x, y, tile, h); f.close() }
        c.fillStyle = '#ccc'; c.fillText(`${at[i]!.toFixed(2)}s`, x + 4, y + h + 13)
        if (i % columns === marked) c.strokeRect(x + 1.5, y + 1.5, tile - 3, h - 3)
        i++
      }
      const data = (c.canvas as HTMLCanvasElement).toDataURL('image/jpeg', 0.85)
      images.push({ name, data: data.slice(data.indexOf(',') + 1) })
    }
    if (look?.grid) {
      // One at a time and large, ruled in the video's own pixels, to measure what is where.
      for (const t of look.times ?? [0]) {
        const k = Math.min(1, 1000 / Math.max(width, height)), c = context(Math.round(width * k), Math.round(height * k)), f = await sink.getSample(begin + within(t) + 0.5 / RATE)
        if (f) { f.draw(c, 0, 0, c.canvas.width, c.canvas.height); f.close() }
        c.font = '11px sans-serif'
        const label = (s: string, x: number, y: number) => { c.fillStyle = '#000a'; c.fillRect(x, y, c.measureText(s).width + 6, 14); c.fillStyle = '#fff'; c.fillText(s, x + 3, y + 11) }
        for (let v = 0; v < Math.max(width, height); v += 100) {
          const p = Math.round(v * k) + 0.5
          for (const colour of ['#0008', '#fff6']) {
            c.strokeStyle = colour; c.setLineDash(colour === '#0008' ? [] : [4, 4]); c.beginPath()
            if (v < width) { c.moveTo(p, 0); c.lineTo(p, c.canvas.height) }
            if (v < height) { c.moveTo(0, p); c.lineTo(c.canvas.width, p) }
            c.stroke()
          }
        }
        for (let v = 0; v < Math.max(width, height); v += 200) { if (v < width) label(String(v), v * k, 0); if (v && v < height) label(String(v), 0, v * k) }
        const data = (c.canvas as HTMLCanvasElement).toDataURL('image/jpeg', 0.85)
        images.push({ name: `${t}s, in pixels`, data: data.slice(data.indexOf(',') + 1) })
      }
      return { images, findings: `- ${width}x${height}, ${duration.toFixed(2)} s; the grid is every 100 pixels of it` }
    }
    if (look) {
      const wide = tall ? 220 : 400, across = tall ? 8 : 4
      if (look.from !== undefined || look.to !== undefined) {
        const a = within(look.from ?? 0), b = within(look.to ?? duration)
        if (b < a) throw new Error(`Nothing between those times; the video is ${duration.toFixed(2)} s`)
        await sheet(`${a.toFixed(2)} to ${b.toFixed(2)}`, spread(a, b, 40), wide, across)
      }
      const at = look.times ?? []
      for (let i = 0; i < at.length; i += 3) await sheet(`around ${at.slice(i, i + 3).join(', ')}`, at.slice(i, i + 3).flatMap(t => Array.from({ length: 16 }, (_, k) => within(Math.min(Math.max(t - 5 / RATE, 0), Math.max(0, last - 15 / RATE)) + k / RATE))), tall ? 160 : 280, 8)
      return { images, findings: `- ${width}x${height}, ${duration.toFixed(2)} s; a closer look at part of it, so nothing was measured` }
    }

    // Four times the size it is measured at: shrunk in one go, fine detail shimmers and hides the cuts.
    const small = context(96 * 4, Math.max(2, Math.round(96 * height / width)) * 4)
    const watcher = new Watcher(), total = Math.max(1, Math.round(duration * RATE))
    let n = 0
    for await (const f of sink.samplesAtTimestamps(Array.from({ length: total }, (_, i) => begin + (i + 0.5) / RATE))) {
      if (f) {
        f.draw(small, 0, 0, small.canvas.width, small.canvas.height)
        f.close()
        watcher.add(quarter(small.getImageData(0, 0, small.canvas.width, small.canvas.height)))
      }
      if (++n % 15 === 0) progress(n / total)
    }
    const picture = watcher.result(known ?? undefined)

    const every = Math.max(1, Math.ceil(duration / 20)) / 2
    const times = Array.from({ length: Math.ceil(duration / every) }, (_, i) => i * every)
    if (wanted.includes('contact')) await sheet('contact', times, tall ? 180 : 360, tall ? 8 : 4)
    if (wanted.includes('phone')) await sheet('phone', times, tall ? 108 : 180, tall ? 10 : 6)
    // Three frames before each cut and four after, a few cuts to a sheet.
    if (wanted.includes('cuts')) for (let i = 0; i < Math.min(picture.cuts.length, 15); i += 5)
      await sheet(`cuts ${i / 5 + 1}`, picture.cuts.slice(i, i + 5).flatMap(t => Array.from({ length: 8 }, (_, k) => Math.max(0, Math.min(t + (k - 3) / RATE, duration - 1 / RATE)))), tall ? 120 : 180, 8, 3)

    // A scene change behind something is judged by what is seen around it.
    const moves = [...picture.moves, ...picture.covered.filter(t => !picture.moves.some(([a, b]) => t > a - 0.1 && t < b + 0.1)).map((t): [number, number] => [t - 0.3, t + 0.3])].sort((a, b) => a[0] - b[0])
    if (wanted.includes('moves')) for (let i = 0; i < Math.min(moves.length, 15); i += 5)
      await sheet(`fast moves ${i / 5 + 1}`, moves.slice(i, i + 5).flatMap(([a, b]) => spread(a - 2 / RATE, b + 2 / RATE, 8, 8)), tall ? 120 : 180, 8)

    const hasSound = !!await input.getPrimaryAudioTrack()
    const buffer = hasSound ? await fetch(address).then(r => r.arrayBuffer()).then(b => new OfflineAudioContext(2, 1, 48000).decodeAudioData(b)) : null
    const channels = buffer ? Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)) : []
    const mono = hits.length && channels.length ? channels[0]!.map((_, i) => channels.reduce((s, c) => s + c[i]!, 0) / channels.length) : null
    const starts = mono ? attacks(mono) : [], peaks = mono ? swells(mono) : []
    return {
      images,
      findings: findings({
        width, height, duration, picture, busy: starts.length / duration,
        sounds: known?.sounds,
        sound: buffer ? loudness(channels) : null,
        hits: hits.map(at => ({ at, off: heard(starts, at, peaks) })),
      }, footage),
    }
  } finally { input.dispose() }
}

/** A quarter the size each way, every pixel the average of sixteen. */
function quarter({ data, width }: ImageData): Uint8ClampedArray {
  const w = width / 4, out = new Uint8ClampedArray(data.length / 16)
  for (let i = 0; i < out.length; i++) {
    const c = i % 4, p = (i - c) / 4, x = p % w * 4, y = (p - p % w) / w * 4
    let sum = 0
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) sum += data[((y + dy) * width + x + dx) * 4 + c]!
    out[i] = sum / 16
  }
  return out
}

function context(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  return x
}
