// Where a layer is on the board, for picking and dragging. The same arithmetic as the renderer's
// transform: scale and rotation turn about the anchor.

import type { Layer } from './model.ts'

export type Point = [number, number]
export type Handle = [-1 | 0 | 1, -1 | 0 | 1]
export type Box = Pick<Layer, 'center' | 'size' | 'anchor' | 'rotation' | 'scale'>

const turn = ([x, y]: Point, deg: number): Point => {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  return [x * c - y * s, x * s + y * c]
}
export const pivotOf = (l: Box): Point => [(l.anchor[0] - 0.5) * l.size[0], (l.anchor[1] - 0.5) * l.size[1]]

/** A point in the layer's own box, measured from its middle, to the board. */
export function toBoard(l: Box, p: Point): Point {
  const v = pivotOf(l), [x, y] = turn([(p[0] - v[0]) * l.scale, (p[1] - v[1]) * l.scale], l.rotation)
  return [l.center[0] + v[0] + x, l.center[1] + v[1] + y]
}
export function toLocal(l: Box, p: Point): Point {
  const v = pivotOf(l), [x, y] = turn([p[0] - l.center[0] - v[0], p[1] - l.center[1] - v[1]], -l.rotation)
  return [x / l.scale + v[0], y / l.scale + v[1]]
}
export const pivot = (l: Box): Point => { const v = pivotOf(l); return [l.center[0] + v[0], l.center[1] + v[1]] }
export const handlePoint = (l: Box, h: Handle): Point => toBoard(l, [h[0] * l.size[0] / 2, h[1] * l.size[1] / 2])
export const corners = (l: Box): Point[] => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Handle[]).map(h => handlePoint(l, h))

export function hits(l: Box, p: Point): boolean {
  if (l.scale <= 0) return false
  const [x, y] = toLocal(l, p)
  return Math.abs(x) <= l.size[0] / 2 && Math.abs(y) <= l.size[1] / 2
}

export function bounds(ls: Box[]): { x0: number; y0: number; x1: number; y1: number } {
  const all = ls.flatMap(corners), xs = all.map(p => p[0]), ys = all.map(p => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** Drag a handle to a place. The opposite side stays still, or the middle does when `centred`. */
export function resize(l: Box, h: Handle, to: Point, keepRatio: boolean, centred: boolean): { center: Point; size: Point } {
  const p = toLocal(l, to), k = centred ? 2 : 1
  const [w, ht] = l.size
  // How far the dragged side is from the side that stays.
  let nw = h[0] ? Math.max(h[0] * p[0] * k + (centred ? 0 : w / 2), 4) : w
  let nh = h[1] ? Math.max(h[1] * p[1] * k + (centred ? 0 : ht / 2), 4) : ht
  if (keepRatio) {
    const kx = nw / w, ky = nh / ht
    // Whichever side moved further leads; an edge leads alone.
    const f = !h[0] ? ky : !h[1] ? kx : Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky
    nw = w * f; nh = ht * f
  }
  const size: Point = [nw, nh]
  const f: Point = centred ? [0, 0] : [-h[0] / 2, -h[1] / 2]
  const was = toBoard(l, [f[0] * w, f[1] * ht])
  const now = toBoard({ ...l, size }, [f[0] * nw, f[1] * nh])
  return { size, center: [l.center[0] + was[0] - now[0], l.center[1] + was[1] - now[1]] }
}

export type Crop = [number, number, number, number]

/** What a box really shows: its crop, less whatever filling the box cuts off the sides. */
export function visibleCrop(l: Pick<Layer, 'crop' | 'sizing' | 'mediaSize' | 'size'>): Crop {
  const [x, y, w, h] = l.crop, [mw, mh] = l.mediaSize
  if (l.sizing === 'fit' || !mw || !mh) return l.crop
  const want = l.size[0] / l.size[1], have = (w * mw) / (h * mh)
  if (have > want) { const n = w * want / have; return [x + (w - n) / 2, y, n, h] }
  const n = h * have / want
  return [x, y + (h - n) / 2, w, n]
}

/** The whole picture, where it would be if none of it were cut off. */
export function uncropped(l: Layer): Pick<Layer, 'crop' | 'size' | 'center'> {
  const [x, y, w, h] = visibleCrop(l), size: Point = [l.size[0] / w, l.size[1] / h]
  const at = toBoard(l, [(0.5 - x - w / 2) * size[0], (0.5 - y - h / 2) * size[1]]), now = toBoard({ ...l, size }, [0, 0])
  return { crop: [0, 0, 1, 1], size, center: [l.center[0] + at[0] - now[0], l.center[1] + at[1] - now[1]] }
}

/** Slide the picture under its box. */
export function slideCrop(l: Box, c: Crop, from: Point, to: Point): Crop {
  const a = toLocal(l, from), b = toLocal(l, to)
  const put = (v: number, n: number) => Math.min(Math.max(v, 0), 1 - n)
  return [put(c[0] - (b[0] - a[0]) / l.size[0] * c[2], c[2]), put(c[1] - (b[1] - a[1]) / l.size[1] * c[3], c[3]), c[2], c[3]]
}

/** Move a side of the box over a picture that stays where it is. */
export function resizeCrop(l: Box, c: Crop, h: Handle, to: Point): { crop: Crop; size: Point; center: Point } {
  const p = toLocal(l, to), side = { ...l }
  const edge = (i: 0 | 1): [number, number] => {
    const n = l.size[i], per = c[i + 2]! / n
    // The picture's own edges, in the layer's box.
    const lo = -n / 2 - c[i]! / per, hi = lo + 1 / per
    let a = -n / 2, b = n / 2
    if (h[i] < 0) a = Math.min(Math.max(p[i], lo), b - 8)
    if (h[i] > 0) b = Math.max(Math.min(p[i], hi), a + 8)
    return [a, b]
  }
  const [x0, x1] = edge(0), [y0, y1] = edge(1)
  const px = c[2] / l.size[0], py = c[3] / l.size[1]
  const crop: Crop = [c[0] + (x0 + l.size[0] / 2) * px, c[1] + (y0 + l.size[1] / 2) * py, (x1 - x0) * px, (y1 - y0) * py]
  side.size = [x1 - x0, y1 - y0]
  const was = toBoard(l, [(x0 + x1) / 2, (y0 + y1) / 2]), now = toBoard(side, [0, 0])
  return { crop, size: side.size, center: [l.center[0] + was[0] - now[0], l.center[1] + was[1] - now[1]] }
}

/** The smallest nudge that lines something up, per axis. Measured from where the drag started, every time. */
export function snap(moving: number[], targets: number[], reach: number): { by: number; at: number | null } {
  let best = { by: 0, at: null as number | null }, d = reach
  for (const t of targets) for (const m of moving) if (Math.abs(t - m) < d) { d = Math.abs(t - m); best = { by: t - m, at: t } }
  return best
}
