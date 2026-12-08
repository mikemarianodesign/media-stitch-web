// Where a layer is on the board, for picking and dragging. The same arithmetic as the renderer's
// transform: scale and rotation turn about the anchor.

import type { Layer, Slice } from './model.ts'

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
    // The corner stays on its diagonal, as near the pointer as it can; an edge leads alone.
    const f = !h[0] ? ky : !h[1] ? kx : (nw * w + nh * ht) / (w * w + ht * ht)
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

/** A picture cut in nine, as pieces: each a part of the picture in its pixels, and where in the box it goes, both [x, y, width, height].
 *  `from` is the part of the picture used, and `unit` how many points one of its pixels is. */
export function sliced(s: Slice, from: Crop, [w, h]: Point, unit = 1): { from: Crop; to: Crop }[] {
  const [x, y, pw, ph] = from, l = s.left * pw, r = s.right * pw, t = s.top * ph, b = s.bottom * ph
  // In a box too small for its corners they shrink together, and never overlap.
  const k = Math.min(s.cornerScale * unit, l + r > 0 ? w / (l + r) : Infinity, t + b > 0 ? h / (t + b) : Infinity)
  type Run = [from: number, size: number, to: number, room: number]
  const along = (at: number, size: number, a: number, z: number, room: number): Run[] => {
    const mid = size - a - z, space = room - (a + z) * k, out: Run[] = [[at, a, 0, a * k]]
    const step = s.center === 'tile' ? mid * k : space, n = step > 0 ? space / step : 0
    // Past this they are too small to see.
    if (n <= 1 || n > 200) out.push([at + a, s.center === 'tile' && n <= 1 ? mid * n : mid, a * k, space])
    else for (let i = 0; i < n - 1e-6; i++) { const part = Math.min(n - i, 1); out.push([at + a, mid * part, a * k + i * step, step * part]) }
    out.push([at + size - z, z, room - z * k, z * k])
    return out.filter(p => p[1] > 1e-6 && p[3] > 1e-6)
  }
  const down = along(y, ph, t, b, h)
  return along(x, pw, l, r, w).flatMap(a => down.map(d => ({ from: [a[0], d[0], a[1], d[1]] as Crop, to: [a[2], d[2], a[3], d[3]] as Crop })))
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
export function resizeCrop(l: Box, c: Crop, h: Handle, to: Point, keepRatio = false, centred = false): { crop: Crop; size: Point; center: Point } {
  const want = resize(l, h, to, keepRatio, centred).size, axes = [0, 1] as const
  // Which way each side grows: 0 is both ways at once.
  const way = axes.map(i => centred ? 0 : h[i])
  // The picture's own edges, in the layer's box, and so how big the box can be.
  const lo = axes.map(i => -l.size[i] / 2 - c[i] / c[i + 2]! * l.size[i])
  const room = axes.map(i => { const hi = lo[i]! + l.size[i] / c[i + 2]!; return way[i]! > 0 ? hi + l.size[i] / 2 : way[i]! < 0 ? l.size[i] / 2 - lo[i]! : 2 * Math.min(hi, -lo[i]!) })
  const f = Math.max(Math.min(want[0] / l.size[0], room[0]! / l.size[0], room[1]! / l.size[1]), 8 / Math.min(...l.size))
  const size = axes.map(i => keepRatio ? l.size[i] * f : h[i] ? Math.max(Math.min(want[i], room[i]!), 8) : l.size[i]) as Point
  const mid = axes.map(i => way[i]! * (size[i] - l.size[i]) / 2) as Point
  const crop = [0, 0, 0, 0] as Crop
  for (const i of axes) {
    const per = c[i + 2]! / l.size[i]
    crop[i] = Math.max(c[i] + (mid[i] - size[i] / 2 + l.size[i] / 2) * per, 0)
    crop[i + 2] = size[i] * per
  }
  const was = toBoard(l, mid), now = toBoard({ ...l, size }, [0, 0])
  return { crop, size, center: [l.center[0] + was[0] - now[0], l.center[1] + was[1] - now[1]] }
}

/** The smallest nudge that lines something up, per axis. Measured from where the drag started, every time. */
export function snap(moving: number[], targets: number[], reach: number): { by: number; at: number | null } {
  let best = { by: 0, at: null as number | null }, d = reach
  for (const t of targets) for (const m of moving) if (Math.abs(t - m) < d) { d = Math.abs(t - m); best = { by: t - m, at: t } }
  return best
}
