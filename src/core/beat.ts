// The beat of some music: found in the sound, kept on a board, and counted in by edits.

import { layerEnd, type Board, type Layer } from './model.ts'

/** `first`: seconds to a beat, at or after 0. */
export interface Beat { bpm: number; first: number }

export const beatTime = (b: Beat, n: number) => b.first + n * 60 / b.bpm
/** The beat nearest a time. */
export const nearestBeat = (b: Beat, t: number) => beatTime(b, Math.round((t - b.first) * b.bpm / 60))

const HOP = 240, RATE = 48000, PER = RATE / HOP

/** Find the beat in 48 kHz sound. Nothing, if it has none that is steady. */
export function findBeat(x: Float32Array): Beat | null {
  const e = rises(x.length > RATE * 150 ? x.subarray(0, RATE * 150) : x), n = e.length
  if (n < PER * 3) return null
  const mean = e.reduce((s, v) => s + v, 0) / n
  if (mean <= 0) return null
  // A little blurred, so that beats a hair apart still agree.
  const soft = e.map((_, i) => (e[i - 2]! || 0) * 0.3 + (e[i - 1]! || 0) * 0.8 + e[i]! + (e[i + 1]! || 0) * 0.8 + (e[i + 2]! || 0) * 0.3 - mean * 3.2)
  const alike = new Map<number, number>()
  const again = (lag: number) => {
    let v = alike.get(lag)
    if (v === undefined) {
      v = 0
      for (let i = lag; i < n; i++) v += soft[i]! * soft[i - lag]!
      alike.set(lag, v = v / Math.max(n - lag, 1))
    }
    return v
  }
  // How alike it is a beat later, and two and four; half and twice as fast are just as alike, so the likeliest speed wins.
  let best = 0, score = -Infinity, steady = 0
  for (let bpm = 60; bpm <= 190; bpm += 0.5) {
    const lag = 60 / bpm * PER, all = [1, 2, 4].filter(k => lag * k < n / 2)
    const raw = all.reduce((s, k) => s + Math.max(again(Math.floor(lag * k)), again(Math.ceil(lag * k))), 0) / all.length, v = raw * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.7) ** 2)
    if (v > score) { score = v; best = bpm; steady = raw / again(0) }
  }
  if (steady < 0.14) return null
  // Then exactly: the speed and start whose beats fall on the most.
  let found = { bpm: best, first: 0 }, most = -Infinity
  const at = (t: number) => { const i = Math.floor(t), f = t - i; return (soft[i] ?? 0) * (1 - f) + (soft[i + 1] ?? 0) * f }
  const comb = (period: number, phase: number) => { let s = 0, c = 0; for (let t = phase; t < n - 1; t += period) { s += at(t); c++ } return s / Math.max(c, 1) }
  const search = (around: number, reach: number, step: number) => {
    for (let bpm = around - reach; bpm <= around + reach + 1e-9; bpm += step) {
      const period = 60 / bpm * PER
      for (let phase = 0; phase < period; phase += 1) { const v = comb(period, phase); if (v > most) { most = v; found = { bpm, first: phase } } }
    }
  }
  search(best, 1.5, 0.1)
  search(found.bpm, 0.1, 0.01)
  // Music is nearly always made at a whole number.
  const whole = Math.round(found.bpm)
  if (Math.abs(whole - found.bpm) < 0.06) {
    let top = -Infinity, first = 0
    for (let phase = 0; phase < 60 / whole * PER; phase += 0.5) { const v = comb(60 / whole * PER, phase); if (v > top) { top = v; first = phase } }
    if (top > most * 0.93) { found = { bpm: whole, first }; most = top }
  }
  return { bpm: Math.round(found.bpm * 100) / 100, first: Math.round((found.first + 0.5) / PER * 1000) / 1000 }
}

/** How hard each beat lands, 0 to 9, and which of every four the bars seem to start on, if any stands out. */
export function accents(x: Float32Array, b: Beat): { beats: number[]; bar: number | null } {
  const e = rises(x), hits: number[] = [], loud: number[] = []
  for (let n = 0; ; n++) {
    const t = beatTime(b, n), at = Math.round(t * PER), from = Math.round(t * RATE), to = from + RATE * 0.15
    if (to > x.length) break
    hits.push(Math.max(0, ...e.slice(Math.max(0, at - 4), at + 5)))
    let s = 0
    for (let i = from; i < to; i++) s += x[i]! ** 2
    loud.push(Math.sqrt(s))
  }
  const scaled = (v: number[]) => { const top = [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * 0.95)] || 1; return v.map(n => Math.min(n / top, 1)) }
  const h = scaled(hits), l = scaled(loud), all = h.map((v, i) => 0.6 * v + 0.4 * l[i]!)
  const mean = [0, 1, 2, 3].map(k => { const v = all.filter((_, i) => i % 4 === k); return v.reduce((s, n) => s + n, 0) / Math.max(v.length, 1) })
  const order = [0, 1, 2, 3].sort((p, q) => mean[q]! - mean[p]!)
  return { beats: all.map(v => Math.round(v * 9)), bar: all.length >= 12 && mean[order[0]!]! > mean[order[1]!]! * 1.12 ? order[0]! : null }
}

/** How much louder it gets, every 5 ms: the bass, which says which half of a beat is the beat, and the rest. */
function rises(x: Float32Array): number[] {
  const hops = Math.floor(x.length / HOP), up = [new Float64Array(hops), new Float64Array(hops)], was = [0, 0]
  const k = 1 - Math.exp(-2 * Math.PI * 150 / RATE)
  let low = 0
  for (let h = 0; h < hops; h++) {
    let bass = 0, rest = 0
    for (let i = Math.max(1, h * HOP); i < (h + 1) * HOP; i++) { low += k * (x[i]! - low); bass += low * low; rest += (x[i]! - x[i - 1]!) ** 2 }
    ;[bass, rest].forEach((v, j) => {
      const level = Math.sqrt(v / HOP)
      up[j]![h] = Math.max(level - was[j]!, 0)
      // Loudness falls away slowly, so a note dying is not followed by a rise that is only noise.
      was[j] = Math.max(level, was[j]! * 0.96)
    })
  }
  const mean = up.map(u => u.reduce((s, v) => s + v, 0) / hops), weight = [3, 1]
  return Array.from({ length: hops }, (_, h) => up.reduce((s, u, j) => s + (mean[j]! > 1e-7 ? weight[j]! * Math.min(u[h]! / mean[j]!, 40) : 0), 0))
}

/** From when to when a clip's own sound is heard. Songs change speed, so only that part should be asked about. */
export const heardOf = (l: Layer, b: Board): [number, number] => [l.trimStart, l.trimStart + (layerEnd(l, b) - l.start) * l.speed]

/** Where a clip's beat falls on its board. */
export function onBoard(b: Beat, clip: { start: number; trimStart: number; speed: number }): Beat {
  const bpm = b.bpm * clip.speed, gap = 60 / bpm, first = clip.start + (b.first - clip.trimStart) / clip.speed
  // Counting from the first one heard.
  return { bpm, first: first + Math.ceil((clip.start - first) / gap - 1e-6) * gap }
}

/** An edit with times like "b8", the ninth beat, or lengths like "b2", two beats, as seconds. */
export function inSeconds(e: any, beat: () => Beat): any {
  const read = (v: any, length: boolean) => {
    const m = typeof v === 'string' ? /^b(-?\d+(?:\.\d+)?)$/.exec(v) : null
    return m ? length ? Number(m[1]) * 60 / beat().bpm : beatTime(beat(), Number(m[1])) : v
  }
  const some = (o: any, times: string[], lengths: string[] = []) => {
    const out = { ...o }
    for (const k of times) if (k in out) out[k] = read(out[k], false)
    for (const k of lengths) if (k in out) out[k] = read(out[k], true)
    return out
  }
  const out = some(e, e.op === 'moveKey' ? ['time', 'to'] : ['time', 'at'], e.op === 'board' ? [] : ['duration', 'by'])
  if (out.op === 'board') out.duration = read(out.duration, false)
  if (out.props && typeof out.props === 'object' && !Array.isArray(out.props)) {
    out.props = some(out.props, ['start', 'end'])
    if (Array.isArray(out.props.sync)) out.props.sync = [out.props.sync[0], read(out.props.sync[1], false)]
  }
  return out
}
