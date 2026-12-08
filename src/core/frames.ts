// Frames: layers that hold other layers. The list stays flat and a layer names its frame; its place is
// measured from the frame's top-left corner, so a frame that moves, turns or fades takes its contents along.

import { inverse, matrix, pivotOf, shifted, tilted, times, toBoard, toLocal, type Box, type Mat } from './geometry.ts'
import { resolve } from './keyframes.ts'
import { childIndex, type Board, type Layer } from './model.ts'

type Get = (id: string) => Layer | undefined
type Place = Pick<Layer, 'center' | 'rotation' | 'scale'>

const flat = <T extends Box>(f: T): T => ({ ...f, rotateX: 0, rotateY: 0, outer: undefined })
/** From inside a frame to the space the frame is in, leaving out any tilt. Frames only move, turn and scale evenly, so a box stays a box. */
function outOf(l: Box, f: Layer): Place {
  const v = pivotOf(l), [x, y] = toBoard(flat(f), [l.center[0] + v[0] - f.size[0] / 2, l.center[1] + v[1] - f.size[1] / 2])
  return { center: [x - v[0], y - v[1]], rotation: l.rotation + f.rotation, scale: l.scale * f.scale }
}
function into(l: Box, f: Layer): Place {
  const v = pivotOf(l), k = { ...flat(f), scale: f.scale || 1 }, [x, y] = toLocal(k, [l.center[0] + v[0], l.center[1] + v[1]])
  return { center: [x + f.size[0] / 2 - v[0], y + f.size[1] / 2 - v[1]], rotation: l.rotation - f.rotation, scale: l.scale / k.scale }
}
function chain(parent: string | null, get: Get): Layer[] {
  const out: Layer[] = []
  for (let f = parent ? get(parent) : undefined; f && !out.includes(f); f = f.parent ? get(f.parent) : undefined) out.push(f)
  return out
}
/** A layer where it is on the board. */
export function toWorld<T extends Box>(l: T, parent: string | null, get: Get): T {
  let outer: Mat | undefined
  for (const f of chain(parent, get)) {
    if ((outer || tilted(f)) && f.scale > 0) {
      // What is inside is tilted as the frame is, on top of however it was.
      const corner = shifted(-f.size[0] / 2, -f.size[1] / 2), to = times(matrix({ ...f, outer: undefined } as Box), corner), was = times(matrix(f, true), corner)
      outer = times(outer ? times(to, outer) : to, inverse(was))
    }
    l = { ...l, ...outOf(l, f) }
  }
  return outer ? { ...l, outer } : l
}
/** A layer on the board, as its frame would have it. */
export function toFrame<T extends Box>(l: T, parent: string | null, get: Get): T {
  for (const f of chain(parent, get).reverse()) l = { ...l, ...into(l, f) }
  return l.outer ? { ...l, outer: undefined } : l
}

const tidy = (v: number) => Math.round(v * 1e6) / 1e6

/** Give a layer another frame, leaving it where it is at a moment. */
export function reparent(b: Board, l: Layer, parent: string | null, t: number) {
  if (l.parent === parent) return
  const get: Get = id => { const x = b.layers.find(x => x.id === id); return x && resolve(x, t) }
  const move = (p: Place): Place => toFrame(toWorld({ anchor: l.anchor, size: l.size, ...p }, l.parent, get), parent, get)
  const d = move({ center: [0, 0], rotation: 0, scale: 1 })
  const center = (c: [number, number]): [number, number] => { const [x, y] = move({ center: c, rotation: 0, scale: 1 }).center; return [tidy(x), tidy(y)] }
  for (const v of [l, ...l.keys.map(k => k.values)]) {
    if (v.center) v.center = center(v.center)
    if (v.rotation !== undefined) v.rotation = tidy(v.rotation + d.rotation)
    if (v.scale !== undefined) v.scale = tidy(v.scale * d.scale)
  }
  l.parent = parent
}

// MARK: layout

/** How big some words are: in one long line, or wrapped in a width. */
export type Measure = (l: Layer, width: number | null) => { width: number; height: number }

/** Every layer as it looks at a moment, each in its own frame's space. A frame's layout is worked out here, as
 *  it is drawn and never stored, so it is right for whatever the words, the font and the keyframes are now. */
export function scene(b: Board, t: number, measure: Measure): Map<string, Layer> {
  const all = new Map(b.layers.map(l => [l.id, { ...resolve(l, t) }]))
  if (![...all.values()].some(l => l.layout || (l.type === 'text' && l.fit !== 'box'))) return all
  const kids = childIndex([...all.values()])
  const inside = (f: Layer) => kids.get(f.id) ?? [], flowing = (f: Layer) => inside(f).filter(k => !k.hidden && k.type !== 'audio')
  const hugs = (f: Layer, i: number) => f.layout!.hug === 'both' || f.layout!.hug === (i ? 'height' : 'width')
  const fills = (k: Layer, i: number) => i ? k.fillHeight : k.fillWidth
  const size = (l: Layer, i: number, v: number) => { l.size = i ? [l.size[0], v] : [v, l.size[1]] }
  const total = (f: Layer, i: number) => flowing(f).reduce((s, k) => s + k.size[i]!, 0) + f.layout!.gap * Math.max(flowing(f).length - 1, 0)

  /** From the inside out: what hugs takes the size of what it holds. */
  const grow = (l: Layer) => {
    const parent = l.parent ? all.get(l.parent) : undefined, stretched = !!parent?.layout && l.fillWidth && !hugs(parent, 0)
    if (l.type === 'text' && l.fit !== 'box') {
      const wraps = l.fit === 'height' || stretched, m = measure(l, wraps ? l.size[0] : null), was = l.size[0]
      l.size = [wraps ? was : Math.ceil(m.width) + 1, Math.ceil(m.height)]
      // Words grow away from the side they line up on.
      l.center = [l.center[0] + (l.align === 'left' ? 1 : l.align === 'right' ? -1 : 0) * (l.size[0] - was) / 2, l.center[1]]
    }
    if (l.type !== 'frame') return
    const y = l.layout, i = y?.flow === 'column' ? 1 : 0, j = 1 - i
    if (y && !hugs(l, j)) for (const k of flowing(l)) if (fills(k, j)) size(k, j, Math.max(l.size[j]! - 2 * y.padding[j]!, 1))
    inside(l).forEach(grow)
    if (!y) return
    if (hugs(l, i)) size(l, i, Math.max(total(l, i) + 2 * y.padding[i]!, 1))
    if (hugs(l, j)) size(l, j, Math.max(...flowing(l).map(k => k.size[j]!), 0) + 2 * y.padding[j]! || 1)
  }
  /** From the outside in: what fills takes what is left, and everything takes its place. */
  const settle = (l: Layer) => {
    const y = l.layout
    if (y) {
      const i = y.flow === 'column' ? 1 : 0, j = 1 - i, ks = flowing(l), room = [0, 1].map(a => l.size[a]! - 2 * y.padding[a]!)
      const takers = hugs(l, i) ? [] : ks.filter(k => fills(k, i))
      if (takers.length) {
        const share = Math.max((room[i]! - y.gap * (ks.length - 1) - ks.filter(k => !takers.includes(k)).reduce((s, k) => s + k.size[i]!, 0)) / takers.length, 1)
        for (const k of takers) { size(k, i, share); grow(k); size(k, i, share) }
      }
      for (const k of ks) if (fills(k, j)) size(k, j, Math.max(room[j]!, 1))
      const left = room[i]! - total(l, i), between = y.justify === 'between' && ks.length > 1
      let at = y.padding[i]! + (y.justify === 'end' ? left : y.justify === 'center' ? left / 2 : 0)
      for (const k of ks) {
        const spare = room[j]! - k.size[j]!, cross = y.padding[j]! + (y.align === 'end' ? spare : y.align === 'center' ? spare / 2 : 0) + k.size[j]! / 2
        const along = at + k.size[i]! / 2
        k.center = i ? [cross, along] : [along, cross]
        at += k.size[i]! + y.gap + (between ? Math.max(left, 0) / (ks.length - 1) : 0)
      }
    }
    if (l.type === 'frame') inside(l).forEach(settle)
  }
  const roots = kids.get(null) ?? []
  roots.forEach(grow)
  roots.forEach(settle)
  return all
}
