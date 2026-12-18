// What can be on the clipboard, and what pasting keyframes means.

import { animated, quantize, valueAt } from './keyframes.ts'
import { reparent } from './frames.ts'
import { layerEnd, subtree, tops, type Board, type Keyframe, type Layer, type Prop } from './model.ts'

/** Some layers and all that is in them, as they are on the board at a moment. */
export function lifted(b: Board, ls: Layer[], t: number): Layer[] {
  const c = structuredClone(b), chosen = tops(c, c.layers.filter(x => ls.some(l => l.id === x.id)))
  for (const l of chosen) reparent(c, l, null, t)
  return chosen.flatMap(l => subtree(c, l))
}

export type Clip =
  | { kind: 'layers'; project: string; layers: Layer[] }
  | { kind: 'board'; project: string; board: Board }
  | { kind: 'key'; layer: string; key: Keyframe }

const visual: Layer['type'][] = ['text', 'rectangle', 'ellipse', 'path', 'image', 'video', 'frame']
/** Which layers a property does anything on. */
const ON: Partial<Record<Prop, Layer['type'][]>> = {
  fontSize: ['text'], textColor: ['text'], reveal: ['text'], crop: ['image', 'video'], exposure: ['image', 'video'], contrast: ['image', 'video'], saturation: ['image', 'video'], warmth: ['image', 'video'], hue: ['image', 'video'], tintAmount: ['image', 'video'], volume: ['audio', 'video'],
  fill: ['rectangle', 'ellipse', 'path', 'frame'], drawFrom: ['rectangle', 'ellipse', 'path'], drawTo: ['rectangle', 'ellipse', 'path'], pathOffset: ['text'], bend: ['text'], cornerRadius: ['rectangle', 'image', 'video', 'frame'],
}
const fits = (p: Prop, l: Layer) => (ON[p] ?? visual).includes(l.type)
const only = (values: Keyframe['values'], l: Layer) => Object.fromEntries(Object.entries(values).filter(([p]) => fits(p as Prop, l)))

/** One keyframe, on some layers, at a moment. */
export function keyEdits(k: Keyframe, to: Layer[], time: number): any[] {
  return to.map(l => ({ op: 'keyframe', layer: l.id, time, props: only(k.values, l), easing: k.in, out: k.out })).filter(e => Object.keys(e.props).length)
}

/** A whole layer's animation, on some others: begun when each begins, and settling where each is. */
export function animationEdits(from: Layer, to: Layer[], b: Board): any[] {
  const props = animated(from)
  return to.flatMap(l => {
    const use = props.filter(p => fits(p, l))
    if (!use.length) return []
    // Half way through its time on screen, a layer has arrived and not yet left.
    const rest = (x: Layer, p: Prop): any => valueAt(x, p, (x.start + layerEnd(x, b)) / 2)
    const value = (p: Prop, v: any) => p === 'center' ? v.map((n: number, i: number) => n - rest(from, p)[i] + rest(l, p)[i])
      : p === 'size' ? v.map((n: number, i: number) => n / rest(from, p)[i] * rest(l, p)[i]) : v
    const keys = from.keys.map(k => ({
      op: 'keyframe', layer: l.id, time: quantize(Math.max(k.time - from.start + l.start, 0)), easing: k.in, out: k.out,
      props: Object.fromEntries(use.filter(p => k.values[p] !== undefined).map(p => [p, value(p, k.values[p])])),
    })).filter(k => Object.keys(k.props).length && k.time <= b.duration)
    return keys.length ? [{ op: 'clearKeyframes', layer: l.id, props: use }, ...keys] : []
  })
}
