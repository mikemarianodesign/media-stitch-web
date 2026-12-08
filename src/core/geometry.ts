// Where a layer is on the board, for picking and dragging. The same arithmetic as the renderer's
// transform: scale and rotation turn about the anchor.

import type { Layer, Slice } from './model.ts'

export type Point = [number, number]
export type Handle = [-1 | 0 | 1, -1 | 0 | 1]
/** `outer` is what the tilted frames around it do to it: from where it would be without their tilt, to where it is. */
export type Box = Pick<Layer, 'center' | 'size' | 'anchor' | 'rotation' | 'scale'> & Partial<Pick<Layer, 'rotateX' | 'rotateY' | 'perspective'>> & { outer?: Mat }

// MARK: in perspective. A flat thing turned in space is still a 3 by 3 matrix away, row by row as the renderer has it.

export type Mat = number[]
export const times = (a: Mat, b: Mat): Mat => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[c + 3]! + a[r * 3 + 2]! * b[c + 6]!))
export const through = (m: Mat, [x, y]: Point): Point => { const w = m[6]! * x + m[7]! * y + m[8]!; return [(m[0]! * x + m[1]! * y + m[2]!) / w, (m[3]! * x + m[4]! * y + m[5]!) / w] }
/** Edge on there is no way back, and what comes out is not a number. */
export function inverse(m: Mat): Mat {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number]
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / (Math.abs(det) < 1e-9 ? NaN : det))
}
export const shifted = (x: number, y: number): Mat => [1, 0, x, 0, 1, y, 0, 0, 1]
export const tilted = (l: Box) => !!(l.rotateX || l.rotateY)

/** The tilt, about the anchor, or null when there is none. The same as CSS perspective() rotateX() rotateY(). */
export function tilt(l: Box): Mat | null {
  if (!tilted(l)) return null
  const rad = Math.PI / 180, x = (l.rotateX ?? 0) * rad, y = (l.rotateY ?? 0) * rad, v = pivotOf(l)
  // Never so near that a corner could swing round past the eye.
  const reach = Math.hypot(Math.abs(v[0]) + l.size[0] / 2, Math.abs(v[1]) + l.size[1] / 2), d = Math.max(l.perspective ?? 1500, reach * 1.1)
  const sx = Math.sin(x), cx = Math.cos(x), sy = Math.sin(y), cy = Math.cos(y)
  return times([cy, 0, 0, sx * sy, cx, 0, cx * sy / d, -sx / d, 1], shifted(-v[0], -v[1]))
}
/** From a layer's own box, measured from its middle, to the board; without its tilt, or its frames', if it is `flat`. */
export function matrix(l: Box, flat = false): Mat {
  const v = pivotOf(l), a = l.rotation * Math.PI / 180, c = Math.cos(a) * l.scale, s = Math.sin(a) * l.scale
  const m = times([c, -s, l.center[0] + v[0], s, c, l.center[1] + v[1], 0, 0, 1], (!flat && tilt(l)) || shifted(-v[0], -v[1]))
  return !flat && l.outer ? times(l.outer, m) : m
}
/** A place on the board, as it would be if the frames around a layer were not tilted. Their contents are moved about there. */
export const untilted = (l: Box, p: Point): Point => l.outer ? through(inverse(l.outer), p) : p

const turn = ([x, y]: Point, deg: number): Point => {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  return [x * c - y * s, x * s + y * c]
}
export const pivotOf = (l: Box): Point => [(l.anchor[0] - 0.5) * l.size[0], (l.anchor[1] - 0.5) * l.size[1]]

/** A point in the layer's own box, measured from its middle, to the board. */
export function toBoard(l: Box, p: Point): Point {
  if (tilted(l) || l.outer) return through(matrix(l), p)
  const v = pivotOf(l), [x, y] = turn([(p[0] - v[0]) * l.scale, (p[1] - v[1]) * l.scale], l.rotation)
  return [l.center[0] + v[0] + x, l.center[1] + v[1] + y]
}
export function toLocal(l: Box, p: Point): Point {
  if (tilted(l) || l.outer) return through(inverse(matrix(l)), p)
  const v = pivotOf(l), [x, y] = turn([p[0] - l.center[0] - v[0], p[1] - l.center[1] - v[1]], -l.rotation)
  return [x / l.scale + v[0], y / l.scale + v[1]]
}
export const pivot = (l: Box): Point => toBoard(l, pivotOf(l))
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
  if (!p.every(Number.isFinite)) return { size: l.size, center: l.center }
  l = { ...l, outer: undefined }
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
export function uncropped(l: Layer): Pick<Layer, 'crop' | 'size' | 'center'> & { anchor?: Point } {
  const [x, y, w, h] = visibleCrop(l), size: Point = [l.size[0] / w, l.size[1] / h]
  const off: Point = [(0.5 - x - w / 2) * size[0], (0.5 - y - h / 2) * size[1]]
  if (tilted(l)) {
    // Tilted about the same spot, or the two would not lie on one plane.
    const v = pivotOf(l), anchor: Point = [(v[0] - off[0]) / size[0] + 0.5, (v[1] - off[1]) / size[1] + 0.5]
    return { crop: [0, 0, 1, 1], size, anchor, center: [l.center[0] + off[0], l.center[1] + off[1]] }
  }
  l = { ...l, outer: undefined } as Layer
  const at = toBoard(l, off), now = toBoard({ ...l, size }, [0, 0])
  return { crop: [0, 0, 1, 1], size, center: [l.center[0] + at[0] - now[0], l.center[1] + at[1] - now[1]] }
}

/** Slide the picture under its box. */
export function slideCrop(l: Box, c: Crop, from: Point, to: Point): Crop {
  const a = toLocal(l, from), b = toLocal(l, to)
  if (![...a, ...b].every(Number.isFinite)) return c
  const put = (v: number, n: number) => Math.min(Math.max(v, 0), 1 - n)
  return [put(c[0] - (b[0] - a[0]) / l.size[0] * c[2], c[2]), put(c[1] - (b[1] - a[1]) / l.size[1] * c[3], c[3]), c[2], c[3]]
}

/** Move a side of the box over a picture that stays where it is. */
export function resizeCrop(l: Box, c: Crop, h: Handle, to: Point, keepRatio = false, centred = false): { crop: Crop; size: Point; center: Point } {
  const want = resize(l, h, to, keepRatio, centred).size, axes = [0, 1] as const
  l = { ...l, outer: undefined }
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
