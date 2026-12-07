// Where a layer is on the board, for picking and dragging. The same arithmetic as the renderer's
// transform: scale and rotation turn about the anchor.

import type { Layer } from './model.ts'

export type Point = [number, number]
export type Handle = [-1 | 0 | 1, -1 | 0 | 1]
type Box = Pick<Layer, 'center' | 'size' | 'anchor' | 'rotation' | 'scale'>

const turn = ([x, y]: Point, deg: number): Point => {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  return [x * c - y * s, x * s + y * c]
}
const pivotOf = (l: Box): Point => [(l.anchor[0] - 0.5) * l.size[0], (l.anchor[1] - 0.5) * l.size[1]]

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

/** The smallest nudge that lines something up, per axis. Measured from where the drag started, every time. */
export function snap(moving: number[], targets: number[], reach: number): { by: number; at: number | null } {
  let best = { by: 0, at: null as number | null }, d = reach
  for (const t of targets) for (const m of moving) if (Math.abs(t - m) < d) { d = Math.abs(t - m); best = { by: t - m, at: t } }
  return best
}
