import { FPS, type Animatable, type Easing, type Fill, type Layer, type Prop } from './model.ts'

export const quantize = (t: number) => Math.round(t * FPS) / FPS

const arrivalOnly = new Set<Easing>(['snap', 'overshoot', 'bounce', 'elastic'])

/** A segment is shaped by both ends: how it leaves the first key and how it lands on the second. */
export function segment(t: number, out: Easing, arrive: Easing): number {
  t = Math.min(Math.max(t, 0), 1)
  if (out === 'hold') return t < 1 ? 0 : 1
  if (arrivalOnly.has(arrive)) return landing(t, arrive)
  const eOut = out === 'ease', eIn = arrive === 'ease'
  if (!eOut && !eIn) return t
  return bezier(t, eOut ? 0.42 : 0, 0, eIn ? 0.58 : 1, 1)
}

function landing(t: number, e: Easing): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  if (e === 'snap') return 1 - Math.pow(2, -10 * t) * (1 - t)
  if (e === 'overshoot') return 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2)
  if (e === 'elastic') return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1
  const n = 7.5625, d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}

/** Bisection: a flat handle makes Newton's slope vanish, and forty steps cost nothing. */
function bezier(x: number, x1: number, y1: number, x2: number, y2: number): number {
  const at = (s: number, a: number, b: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  let lo = 0, hi = 1
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; at(mid, x1, x2) < x ? (lo = mid) : (hi = mid) }
  return at((lo + hi) / 2, y1, y2)
}

export function rgba(hex: string): [number, number, number, number] {
  let h = hex.replace('#', '')
  if (h.length <= 4) h = [...h].map(c => c + c).join('')
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
  return [n(0), n(2), n(4), h.length === 8 ? n(6) : 255]
}
const toHex = (c: number[]) =>
  '#' + c.map(v => Math.round(Math.min(Math.max(v, 0), 255)).toString(16).padStart(2, '0')).join('')
const mix = (a: number, b: number, t: number) => a + (b - a) * t

function mixColor(a: string, b: string, t: number): string {
  const x = rgba(a), y = rgba(b)
  return toHex(x.map((v, i) => mix(v, y[i]!, t)))
}

export function mixValue(a: any, b: any, t: number): any {
  if (typeof a === 'number' && typeof b === 'number') return mix(a, b, t)
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => mix(v, b[i], t))
  if (typeof a === 'string' && typeof b === 'string') return mixColor(a, b, t)
  // Two gradients blend where their colours pair up; anything else is a cut.
  if (a?.colors && b?.colors && a.colors.length === b.colors.length)
    return { ...b, angle: mix(a.angle ?? 90, b.angle ?? 90, t), colors: a.colors.map((c: string, i: number) => mixColor(c, b.colors[i], t)) } as Fill
  return t < 1 ? a : b
}

/** The layer as it looks at a time. The renderer draws what it is handed and knows nothing of keys. */
export function resolve(l: Layer, t: number): Layer {
  if (!l.keys.length) return l
  const out: any = { ...l }
  for (const p of animated(l)) out[p] = valueAt(l, p, t)
  out.opacity = Math.min(Math.max(out.opacity, 0), 1)
  out.blur = Math.max(out.blur, 0)
  out.backgroundBlur = Math.max(out.backgroundBlur, 0)
  return out
}

export function animated(l: Layer): Prop[] {
  return [...new Set(l.keys.flatMap(k => Object.keys(k.values) as Prop[]))]
}

/** Bracketed by the nearest keys that CARRY the property; held outside them. */
export function valueAt<P extends Prop>(l: Layer, p: P, t: number): Animatable[P] {
  const ks = l.keys.filter(k => k.values[p] !== undefined)
  if (!ks.length) return l[p]
  if (t <= ks[0]!.time) return ks[0]!.values[p]!
  for (let i = 1; i < ks.length; i++) {
    const a = ks[i - 1]!, b = ks[i]!
    if (t < b.time) return mixValue(a.values[p], b.values[p], segment((t - a.time) / (b.time - a.time), a.out, b.in))
  }
  return ks.at(-1)!.values[p]!
}

/** Keys at one moment merge: two at one time has no meaning. */
export function setKey(l: Layer, time: number, values: Partial<Animatable>, side: { in?: Easing; out?: Easing } = {}) {
  const t = quantize(time)
  let k = l.keys.find(k => Math.abs(k.time - t) < 0.0005)
  if (!k) { k = { time: t, values: {}, in: 'ease', out: 'ease' }; l.keys.push(k) }
  Object.assign(k.values, values)
  if (side.in) k.in = side.in
  if (side.out) k.out = side.out
  l.keys.sort((a, b) => a.time - b.time)
}
