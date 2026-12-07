// Sound effects and a music bed, made from arithmetic: nothing to download, and nobody's rights to ask about.
// The same request always makes the same file.

const RATE = 48000
export const EFFECTS = {
  whoosh: 'something flies past; a whip or slide. Loudest at 0.25 s, so start it 0.25 s before the cut',
  swish: 'a short whoosh, for something small. Loudest at 0.1 s',
  pop: 'something appears',
  click: 'a tap or a button',
  hit: 'a scene lands, hard',
  boom: 'deep and long, for the biggest moment',
  riser: 'builds for 2 s into what comes next, so start it 2 s before',
  chime: 'a bright bell, for a win or the logo',
} as const
export const MUSIC = {
  calm: { about: 'soft chords and a slow pulse', bpm: 90 },
  upbeat: { about: 'bright and bouncy', bpm: 120 },
  driving: { about: 'darker, with a beat on every beat', bpm: 128 },
} as const
export type Effect = keyof typeof EFFECTS
export type Style = keyof typeof MUSIC

export interface Sound { sound: string; style?: string; bpm?: number; length?: number; drop?: number }

/** A WAV file and what to call it. `length`: how long music should be unless it says. */
export function makeSound(s: Sound, length: number): { name: string; wav: Uint8Array<ArrayBuffer> } {
  if (s.sound !== 'music') {
    if (!Object.hasOwn(EFFECTS, s.sound)) throw new Error(`sound: music, or one of ${Object.keys(EFFECTS).join(', ')}`)
    return { name: `${s.sound}.wav`, wav: wav(effect(s.sound as Effect)) }
  }
  const style = s.style ?? 'upbeat'
  if (!Object.hasOwn(MUSIC, style)) throw new Error(`style: one of ${Object.keys(MUSIC).join(', ')}`)
  const within = (v: unknown, name: string, a: number, b: number) => { if (typeof v !== 'number' || !(v >= a && v <= b)) throw new Error(`${name}: ${a} to ${b}`); return v }
  const bpm = within(s.bpm ?? MUSIC[style as Style].bpm, 'bpm', 60, 180), long = within(s.length ?? Math.min(length, 180), 'length', 1, 180), drop = within(s.drop ?? (long < 6 ? 0 : 240 / bpm), 'drop', 0, long)
  return { name: `${style} music ${bpm} bpm ${Math.round(long * 100) / 100}s${drop ? ` drop ${Math.round(drop * 100) / 100}s` : ''}.wav`, wav: wav(music(style as Style, bpm, long, drop)) }
}

type Stereo = [Float32Array, Float32Array]
const stereo = (seconds: number): Stereo => { const n = Math.ceil(seconds * RATE); return [new Float32Array(n), new Float32Array(n)] }

/** Add a voice: `f` is given seconds since it began. */
function voice(out: Stereo, at: number, long: number, gain: number, pan: number, f: (t: number) => number) {
  const from = Math.round(at * RATE), n = Math.round(long * RATE), l = gain * Math.min(1, 1 - pan), r = gain * Math.min(1, 1 + pan)
  for (let i = 0; i < n; i++) {
    const j = from + i
    if (j < 0 || j >= out[0].length) continue
    // Never begin or end on a click.
    const v = f(i / RATE) * Math.min(1, i / 48, (n - i) / 240)
    out[0][j]! += v * l
    out[1][j]! += v * r
  }
}
const TAU = Math.PI * 2
/** Noise from a seed, so that it is the same noise every time. */
function noise(seed: number) { let s = seed * 48271 % 2147483647; return () => (s = s * 48271 % 2147483647) / 1073741823.5 - 1 }
/** A resonant filter whose pitch can move: low, band or high. */
function filtered(src: (t: number) => number, kind: 'low' | 'band' | 'high', cut: (t: number) => number, q: number) {
  let low = 0, band = 0
  return (t: number) => {
    const g = Math.tan(Math.PI * Math.min(cut(t), RATE * 0.45) / RATE), k = 1 / q, v = src(t)
    const high = (v - (k + g) * band - low) / (1 + g * (k + g)), b = g * high + band, l = g * b + low
    band = g * high + b; low = g * b + l
    return kind === 'low' ? l : kind === 'band' ? b * k : high
  }
}
/** A saw without the harshness of a jump. */
function saw(f: number, phase: number) {
  const d = f / RATE
  let p = phase
  return () => {
    p += d; if (p >= 1) p -= 1
    const edge = p < d ? (p / d - 1) : p > 1 - d ? ((p - 1) / d + 1) : 0
    return 2 * p - 1 + (p < d ? edge * edge : p > 1 - d ? -edge * edge : 0)
  }
}
const thump = (from: number, to: number, fall: number, decay: number) => (t: number) => Math.sin(TAU * (to * t + (from - to) * fall * (1 - Math.exp(-t / fall)))) * Math.exp(-t / decay)
const swell = (peak: number, rise: number, fall: number) => (t: number) => t < peak ? Math.exp(-(((t - peak) / rise) ** 2)) : Math.exp(-(t - peak) / fall)

function effect(e: Effect): Stereo {
  const out = stereo({ whoosh: 0.7, swish: 0.35, pop: 0.2, click: 0.08, hit: 0.9, boom: 2.5, riser: 2.05, chime: 2.2 }[e])
  const air = (seed: number, pan: number, gain: number, long: number, cut: (t: number) => number, q: number, env: (t: number) => number) => {
    const n = noise(seed), f = filtered(n, 'band', cut, q)
    voice(out, 0, long, gain, pan, t => f(t) * env(t))
  }
  switch (e) {
    case 'whoosh': for (const side of [-1, 1]) air(5 + side, side * 0.5, 2, 0.7, t => 300 + 2600 * swell(0.25, 0.13, 0.15)(t), 1.4, swell(0.25, 0.11, 0.12)); break
    case 'swish': for (const side of [-1, 1]) air(15 + side, side * 0.4, 2, 0.35, t => 900 + 4200 * swell(0.1, 0.05, 0.08)(t), 1.6, swell(0.1, 0.045, 0.05)); break
    case 'pop': voice(out, 0, 0.2, 1, 0, t => Math.sin(TAU * (380 * t + 900 * t * t * 4)) * Math.exp(-t / 0.035)); break
    case 'click': { const n = noise(3), f = filtered(n, 'band', () => 3200, 3); voice(out, 0, 0.08, 1, 0, t => f(t) * Math.exp(-t / 0.006) * 2 + Math.sin(TAU * 1500 * t) * Math.exp(-t / 0.01) * 0.5); break }
    case 'hit': voice(out, 0, 0.9, 1, 0, thump(190, 46, 0.03, 0.2)); air(9, 0, 1.5, 0.4, t => 400 + 3000 * Math.exp(-t / 0.04), 0.8, t => Math.exp(-t / 0.06)); break
    case 'boom': voice(out, 0, 2.5, 1, 0, thump(120, 34, 0.06, 0.7)); air(8, 0, 0.8, 1.5, t => 120 + 900 * Math.exp(-t / 0.2), 0.8, t => Math.exp(-t / 0.35)); break
    case 'riser': {
      for (const side of [-1, 1]) air(25 + side, side * 0.5, 1.2, 2, t => 300 * 2 ** (t * 2.2), 1.5, t => (t / 2) ** 2.2)
      let p = 0
      voice(out, 0, 2, 0.25, 0, t => { p += 220 * 2 ** (t * 0.5) / RATE; return Math.sin(TAU * p) * (t / 2) ** 2 })
      break
    }
    case 'chime': [880, 1318.5, 1760, 2637].forEach((f, i) => voice(out, i * 0.07, 2, 0.5 / (1 + i * 0.4), (i % 2 ? 1 : -1) * 0.3, t => (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t / 0.2)) * Math.exp(-t / 0.5))); break
  }
  return peaked(out, 0.8)
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Chords over a beat. Before `drop` there is no beat; every fourth bar takes a breath; it ends on a chord that rings out. */
function music(style: Style, bpm: number, long: number, drop: number): Stereo {
  const beat = 60 / bpm, bar = beat * 4, out = stereo(long), low = stereo(long), pads = stereo(long), plucks = stereo(long)
  // In semitones above the root: the bass note, then the chord.
  const chords = { calm: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 16]], upbeat: [[0, 4, 7, 12], [7, 11, 14, 19], [9, 12, 16, 21], [5, 9, 12, 17]], driving: [[0, 3, 7, 12], [8, 12, 15, 20], [3, 7, 10, 15], [10, 14, 17, 22]] }[style]
  const root = { calm: 60, upbeat: 60, driving: 57 }[style]
  // Bars are counted from the drop, so that it lands on one.
  const first = -Math.ceil(drop / bar - 1e-6), time = (b: number) => drop + b * bar
  let last = Math.floor((long - Math.min(1.5, long / 4) - drop) / bar + 1e-6)
  if (last <= first) last = first + 1
  const close = Math.min(Math.max(time(last), 0), long)
  const chord = (b: number) => chords[((b % 4) + 4) % 4]!

  const pad = (c: number[], at: number, end: number, gain: number) => c.forEach((n, k) => {
    for (const side of [-1, 1]) {
      const s = saw(hz(root + n - (k === 3 ? 12 : 0)) * (1 + side * 0.003), (k * 0.37 + side * 0.19 + 1) % 1), f = filtered(s, 'low', () => style === 'calm' ? 800 : 1300, 0.7), d = end - at
      voice(pads, at, d + 0.15, gain * 0.1, side * 0.6, t => f(t) * Math.min(1, t / 0.08) * Math.min(1, (d + 0.15 - t) / 0.15))
    }
  })
  const pluck = (n: number, at: number, gain: number, pan: number) => { const f = hz(n); voice(plucks, at, 0.6, gain, pan, t => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2 * t) * Math.exp(-t / 0.08) + 0.15 * Math.sin(TAU * f * 4 * t) * Math.exp(-t / 0.03)) * Math.exp(-t / 0.16)) }
  const kicks: number[] = []
  const kick = (at: number, gain = 1) => { kicks.push(at); voice(out, at, 0.35, 0.65 * gain, 0, thump(150, 48, 0.025, style === 'calm' ? 0.1 : 0.14)) }
  const tss = (at: number, gain: number, decay: number, seed: number) => { const n = noise(seed), f = filtered(n, 'high', () => 7500, 0.8); voice(out, at, 0.2, gain * 2.2, seed % 2 ? 0.25 : -0.25, t => f(t) * Math.exp(-t / decay)) }
  const clap = (at: number, seed: number) => { const n = noise(seed), f = filtered(n, 'band', () => 1700, 1.2); voice(out, at, 0.3, 0.9, 0, t => f(t) * (Math.exp(-t / 0.07) + (t < 0.03 ? Math.exp(-(t % 0.011) / 0.004) : 0))) }

  for (let b = first; b < last; b++) {
    const at = time(b), c = chord(b), on = b >= 0, late = b >= Math.max(2, (last - 1) / 2), breath = b % 4 === 3 || b === last - 1
    pad(c, Math.max(at, 0), Math.min(at + bar, close), on ? 1 : 0.8)
    // The tune: eighths over the chord, sixteenths later on.
    const step = style === 'calm' ? beat : beat / 2
    for (let i = 0; i < Math.round(bar / step); i++) {
      const t = at + i * step, n = c[[0, 2, 1, 3, 2, 1, 3, 2][i % 8]!]! + root + 12
      if (t >= -1e-6 && t < close - 1e-6) pluck(n, t, on ? 0.2 : 0.16, i % 2 ? 0.4 : -0.4)
      if (late && style !== 'calm' && t + step / 2 < close) pluck(n + 12, t + step / 2, 0.07, i % 2 ? -0.6 : 0.6)
    }
    if (!on) continue
    for (let i = 0; i < 4; i++) {
      const t = at + i * beat, rest = breath && i === 3
      if (style === 'calm' ? i % 2 === 0 : !rest) kick(t, style === 'calm' ? 0.7 : 1)
      if (style !== 'calm' && i % 2) clap(t, 100 + i)
      tss(t + beat / 2, style === 'calm' ? 0.08 : 0.2, 0.035, 41 + i)
      if (style === 'driving') for (const q of [0.25, 0.75]) tss(t + beat * q, 0.09, 0.02, 51 + i)
      if (rest && style !== 'calm') for (const q of [0.5, 0.75]) clap(t + beat * q, 110 + i)
      // The bass keeps out of the kick's way.
      for (const q of style === 'calm' ? (i % 2 ? [] : [0]) : style === 'driving' ? [0.25, 0.5, 0.75] : [0.5]) {
        const f = hz(root + c[0]! - 24 - (c[0]! > 6 ? 12 : 0) + (style === 'driving' ? 12 : 0)), d = style === 'calm' ? beat * 1.8 : beat * (style === 'driving' ? 0.22 : 0.45), s = saw(f, 0.5), g = filtered(s, 'low', x => 180 + 500 * Math.exp(-x / 0.08), 0.8)
        voice(low, t + q * beat, d, 0.42, 0, x => g(x) + 0.6 * Math.sin(TAU * f * x))
      }
    }
  }
  // Home.
  pad(chords[0]!, close, long, 1)
  chords[0]!.forEach((n, i) => pluck(root + 12 + n, close + i * 0.02, 0.18, i % 2 ? 0.3 : -0.3))
  if (last > 0) { kick(close); tss(close, 0.3, 0.25, 77) }
  voice(low, close, Math.min(1.5, long - close), 0.5, 0, t => Math.sin(TAU * hz(root - 24) * t) * Math.exp(-t / 0.5))

  // Weighted for a phone, whose speaker has no bass. Everything but the drums ducks under the kick, and the plucks echo from side to side.
  const n = out[0].length, duck = new Float32Array(n).fill(1), d = Math.round(beat * 0.75 * RATE), deep = style === 'calm' ? 0.2 : 0.6
  for (const k of kicks) for (let i = 0, j = Math.round(k * RATE), len = Math.round(0.28 * RATE); i < len && j + i < n; i++) if (j + i >= 0) duck[j + i] = Math.min(duck[j + i]!, 1 - deep * (1 - i / len))
  for (let i = d; i < n; i++) { const l = plucks[0][i - d]!, r = plucks[1][i - d]!; plucks[0][i]! += r * 0.4; plucks[1][i]! += l * 0.4 }
  const tail = Math.min(1.5, long - close) * RATE
  for (let s = 0; s < 2; s++) for (let i = 0; i < n; i++)
    out[s as 0]![i] = Math.tanh((out[s as 0]![i]! + (pads[s as 0]![i]! * 1.5 + plucks[s as 0]![i]! * 1.7 + low[s as 0]![i]! * 0.4) * duck[i]!) * 0.9) * Math.min(1, (n - i) / Math.max(tail, 1))
  return peaked(out, 0.8)
}

function peaked(x: Stereo, to: number): Stereo {
  let most = 1e-9
  for (const c of x) for (const v of c) most = Math.max(most, Math.abs(v))
  for (const c of x) for (let i = 0; i < c.length; i++) c[i]! *= to / most
  return x
}

function wav(x: Stereo): Uint8Array<ArrayBuffer> {
  const n = x[0].length, d = new DataView(new ArrayBuffer(44 + n * 4)), word = (at: number, s: string) => [...s].forEach((c, i) => d.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF'); d.setUint32(4, 36 + n * 4, true); word(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true)
  d.setUint32(24, RATE, true); d.setUint32(28, RATE * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true); word(36, 'data'); d.setUint32(40, n * 4, true)
  for (let i = 0; i < n; i++) for (let s = 0; s < 2; s++) d.setInt16(44 + i * 4 + s * 2, Math.round(Math.max(-1, Math.min(1, x[s as 0]![i]!)) * 32767), true)
  return new Uint8Array(d.buffer)
}
