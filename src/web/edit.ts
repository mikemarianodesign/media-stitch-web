// Working on the canvas: pick, move, resize, rotate, and type.

import { ancestors, isVisible, subtree, tops, type Layer } from '../core/model.ts'
import { resizeCrop, slideCrop, uncropped, visibleCrop, bounds, corners, handlePoint, hits, matrix, pivot, resize, snap, tilted, toBoard, untilted, type Box, type Handle, type Point } from '../core/geometry.ts'
import { boardAt, row } from './view.ts'
import { moveInto } from './tree.ts'
import { toast } from './ui.ts'
import { app, board, boardOf, change, changed, chosen, chosenTops, commit, doc, drop, now, playhead, preview, seen, within, select, selected } from './state.ts'

const HANDLES: Handle[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const NS = 'http://www.w3.org/2000/svg'
const stage = document.getElementById('stage')!, canvas = document.getElementById('board')!
const svg = document.getElementById('overlay') as unknown as SVGSVGElement
const editor = document.getElementById('editor')!, words = document.getElementById('words')!

const zoom = () => canvas.getBoundingClientRect().width / (board()?.width ?? 1)
export function point(e: { clientX: number; clientY: number }): Point {
  const r = canvas.getBoundingClientRect(), k = zoom()
  return [(e.clientX - r.left) / k, (e.clientY - r.top) / k]
}

// MARK: drawing the selection

export function overlay() {
  const b = board(); if (!b) return
  const r = canvas.getBoundingClientRect(), s = stage.getBoundingClientRect(), k = zoom()
  Object.assign(svg.style, { left: r.left - s.left + 'px', top: r.top - s.top + 'px', width: r.width + 'px', height: r.height + 'px' })
  svg.replaceChildren()
  const add = (tag: string, a: Record<string, any>) => {
    const el = document.createElementNS(NS, tag)
    for (const [n, v] of Object.entries(a)) el.setAttribute(n, v)
    svg.append(el)
  }
  const px = (p: Point): Point => [p[0] * k, p[1] * k]
  const line = (a: Point, c: Point, cls: string) => { const [x1, y1] = px(a), [x2, y2] = px(c); add('line', { x1, y1, x2, y2, class: cls }) }
  if (app.guides.x !== null) line([app.guides.x, 0], [app.guides.x, b.height], 'guide')
  if (app.guides.y !== null) line([0, app.guides.y], [b.width, app.guides.y], 'guide')
  if (app.playing || app.editing) { if (app.editing) placeEditor(); return }
  const ls = selected().filter(l => l.type !== 'audio').map(seen)
  const over = b.layers.find(l => l.id === app.hover && l.type !== 'audio' && !app.selection.has(l.id) && isVisible(l, b, app.time))
  if (over) add('polygon', { points: corners(seen(over)).map(p => px(p).join()).join(' '), class: 'outline' })
  for (const l of ls) add('polygon', { points: corners(l).map(p => px(p).join()).join(' '), class: 'outline' })
  // And on the other boards, where they stand.
  for (const { b: o, x } of row()) if (o.id !== b.id)
    for (const l of o.layers) if (app.selection.has(l.id) && l.type !== 'audio') add('polygon', { points: corners(seen(l)).map(p => px([p[0] + x, p[1]]).join()).join(' '), class: 'outline' })
  if (!ls.length) return
  const square = (p: Point, h: Handle, rotation: number) => {
    const [x, y] = px(p), n = h[0] && h[1] ? 9 : 7
    const angle = Math.atan2(h[1], h[0]) * 180 / Math.PI + rotation
    const cursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(angle / 45) % 4) + 4) % 4]
    add('rect', { x: x - n / 2, y: y - n / 2, width: n, height: n, class: 'handle', 'data-handle': h.join(), style: `cursor:${cursor}` })
  }
  // Several have one box between them, and go by its corners.
  if (chosen().length > 1) {
    const mine = movable()
    if (!mine.length || (mine.length === 1 && !spans())) return
    const box = boxed(mine)
    add('polygon', { points: corners(box).map(p => px(p).join()).join(' '), class: 'outline' })
    for (const h of HANDLES) if (h[0] && h[1]) square(handlePoint(box, h), h, 0)
    return
  }
  if (ls[0]!.locked) return
  const l = ls[0]!
  // Out past the top edge, whichever way that has come to point.
  const top = px(handlePoint(l, [0, -1])), mid = px(toBoard(l, [0, 0])), up: Point = [top[0] - mid[0], top[1] - mid[1]]
  const a = Math.hypot(...up) > 0.5 ? Math.atan2(up[1], up[0]) : (l.rotation - 90) * Math.PI / 180
  const knob: Point = [top[0] + Math.cos(a) * 24, top[1] + Math.sin(a) * 24]
  if (!app.cropping) add('line', { x1: top[0], y1: top[1], x2: knob[0], y2: knob[1], class: 'outline' })
  if (!app.cropping) add('circle', { cx: knob[0], cy: knob[1], r: 6, class: 'knob', 'data-rotate': 1 })
  for (const h of HANDLES) square(handlePoint(l, h), h, a * 180 / Math.PI + 90)
}

// MARK: dragging

/** The frontmost thing at a point, however deep in frames. */
function deepest(p: Point, skip: Layer[] = [], only?: Layer['type']): Layer | undefined {
  const b = board()
  return b?.layers.findLast(l => {
    if (l.type === 'audio' || (only && l.type !== only) || skip.includes(l) || !hits(seen(l), p)) return false
    const fs = ancestors(b, l)
    return isVisible(l, b, app.time) && [l, ...fs].every(x => !x.locked && now(x).opacity > 0.01) && fs.every(f => !f.clip || hits(seen(f), p))
  })
}
/** A frame is picked as one thing until you have gone into it, which is to say until something in it is selected. */
function pick(p: Point, add = false, deep = false): Layer | undefined {
  const b = board(), hit = deepest(p)
  if (!b || !hit) return
  // ⌘ goes straight to what is inside. So does ⇧, unless it is whole things that are being picked.
  if (deep || (add && !selected().length && chosen().every(l => l.parent))) return hit
  const entered = new Set(selected().flatMap(l => ancestors(b, l)))
  return [hit, ...ancestors(b, hit)].findLast(l => !entered.has(l)) ?? hit
}

/** The keys held during a drag. */
type Held = Pick<PointerEvent, 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>
interface Drag { move(p: Point, e: Held): any[]; at?: Point; leave?: any[]; click?(): void; drop?(p: Point): any[]; carry?: Layer[]; size?: Point; to?: string; from: Point; x: number; y: number; travelled: boolean; edits: any[] }
let drag: Drag | null = null

export function startEditing(pause: () => void, focus: (board: string, keep?: string[]) => void) {
  stage.addEventListener('pointerdown', e => {
    if (e.button || editor.contains(e.target as Node) || (e.target as Element).closest('#tools, #names')) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    finishTyping()
    pause()
    if (!board()) return
    const target = e.target as Element
    // A press on another board is a press on that board, so it can pick up what is there.
    const sliding = app.cropping && selected()[0] && hits(whole(seen(selected()[0]!)), point(e))
    const over = sliding || target.hasAttribute('data-handle') || target.hasAttribute('data-rotate') ? null : boardAt(point(e))
    // With ⌥ it is a copy being dragged, and ⇧ then only keeps it straight.
    const add = !e.altKey && (e.shiftKey || e.metaKey || e.ctrlKey)
    // With ⇧ or ⌘ what is picked on the other boards stays picked.
    // So does it with a press on something picked already, which may be the start of moving them all.
    if (over) {
      const q: Point = [point(e)[0] - over.x, point(e)[1]]
      const held = add || over.b.layers.some(l => app.selection.has(l.id) && !l.locked && l.type !== 'audio' && isVisible(l, over.b, playhead(over.b)) && hits(seen(l), q))
      focus(over.b.id, held ? [...app.selection] : [])
    }
    const p = point(e)
    const handle = target.getAttribute('data-handle'), only = selected()[0]
    const base = { from: p, x: e.clientX, y: e.clientY, travelled: false, edits: [] }
    if (app.cropping && only) {
      if (handle) drag = { ...base, move: cropping(only, handle.split(',').map(Number) as Handle) }
      // Anywhere on the picture, the part cut off included: the box can be a thin strip of it.
      else if (sliding) drag = { ...base, move: cropping(only, null) }
      else { app.cropping = null; changed(); return }
    } else if (handle && chosen().length > 1) drag = { ...base, move: enlarging(handle.split(',').map(Number) as Handle) }
    else if (handle && only) drag = { ...base, move: resizing(only, handle.split(',').map(Number) as Handle) }
    else if (target.hasAttribute('data-rotate') && only) drag = { ...base, move: rotating(only, p) }
    else {
      const hit = pick(p, add, e.metaKey || e.ctrlKey)
      const inside = selected().some(l => !l.locked && hits(seen(l), p))
      let click: (() => void) | undefined
      if (!hit && !inside) { if (!add) select([]) ; return }
      // A press inside the selection may be the start of moving it, even under something else;
      // only a click that goes nowhere picks what is on top.
      if (inside && !add) click = () => hit && select([hit.id])
      // Let go of only on a click, so a drag can start with ⇧ held.
      else if (hit && app.selection.has(hit.id)) click = () => select([hit.id], true)
      else if (hit) {
        // A frame and something in it are not picked together: the frame gives way.
        if (add) for (const f of ancestors(board()!, hit)) app.selection.delete(f.id)
        select([hit.id], add)
      }
      drag = { ...base, click, move: moving(), drop: dropping(), carry: carried(), size: selected()[0] && now(selected()[0]!).size }
    }
    stage.setPointerCapture(e.pointerId)
  })
  stage.addEventListener('pointermove', e => {
    if (!drag) return
    // A click is a drag of no length, and must not move anything.
    if (!drag.travelled && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return
    drag.travelled = true
    step(drag, point(e), e)
  })
  const step = (d: Drag, p: Point, e: Held) => {
    d.at = p
    // ⌥ leaves a copy behind. It is put somewhere, not animated there.
    const copying = e.altKey && !!d.carry?.length, recording = app.recording
    if (copying) app.recording = false
    d.edits = d.move(p, e)
    app.recording = recording
    crossing(d, p)
    d.leave = copying ? d.carry!.map(l => ({ op: 'duplicate', layer: l.id, leave: true })) : []
    d.edits.unshift(...d.leave)
    stage.style.cursor = copying ? 'copy' : ''
    preview(d.edits)
  }
  // ⇧ or ⌥ pressed or let go part way counts at once, without waiting for the pointer to move.
  for (const kind of ['keydown', 'keyup'] as const) addEventListener(kind, e => {
    if (!drag || !['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) return
    e.preventDefault()
    if (drag.at) step(drag, drag.at, e)
  })
  const end = (keep: boolean, p?: Point) => {
    const d = drag
    drag = null
    stage.style.cursor = ''
    app.guides = { x: null, y: null }
    if (!d) return
    if (d.travelled && keep) {
      const more = p && !d.to ? d.drop?.(p) : null
      commit(more?.length ? [...d.leave ?? [], ...more] : d.edits)
      if (d.to) { focus(d.to, d.carry!.map(l => l.id)); toast(`Moved to ${board()!.name}`) }
    }
    else { drop(); if (keep) d.click?.() }
    changed()
  }
  stage.addEventListener('pointerup', e => end(true, point(e)))
  stage.addEventListener('pointercancel', () => end(false))
  addEventListener('keydown', e => { if (e.key === 'Escape' && drag) { end(false); e.stopImmediatePropagation() } }, true)
  stage.addEventListener('dblclick', e => {
    // While typing, a double-click picks a word, as it does anywhere.
    if ((e.target as Element).closest('#tools, #names, #editor')) return
    const b = board(), p = point(e), picked = pick(p), leaf = deepest(p)
    if (app.cropping) { app.cropping = null; changed(); return }
    // Into a frame, a step at a time; then whatever the thing itself does.
    if (b && leaf && picked?.type === 'frame' && leaf !== picked) {
      const path = [leaf, ...ancestors(b, leaf)]
      select([path[path.indexOf(picked) - 1]!.id])
      return
    }
    const hit = picked
    if (hit?.type === 'image' || hit?.type === 'video') { select([hit.id]); crop() }
    if (hit?.type === 'text') { select([hit.id]); type(hit) }
  })
}

/** Carried over another board, it is on that board: the pointer says which. */
function crossing(d: Drag, p: Point) {
  const over = d.carry?.length && !spans() ? boardAt(p) : undefined
  d.to = over && over.b.id !== board()!.id ? over.b.id : undefined
  if (!d.to) return
  app.guides = { x: null, y: null }
  const held = d.carry!.length === 1 && laidOut(d.carry![0]!)
  if (held) d.edits = []
  d.edits.push({ op: 'toBoard', layers: d.carry!.map(l => l.id), to: d.to, by: [-over!.x, 0], time: app.time })
  // A layout had it where it was, so it goes where the pointer is.
  if (held) d.edits.push({ op: 'set', layer: d.carry![0]!.id, time: app.time, props: { center: [round(p[0] - over!.x), round(p[1])], size: d.size } })
}
const at = (l: Layer, t = seen(l)) => ({ l, t })

function moving(): Drag['move'] {
  const b = board()!, chosen = movable()
  if (chosen.length === 1 && !spans() && laidOut(chosen[0]!)) return shuffling(chosen[0]!)
  // What is picked on the other boards goes the same way.
  const free = carried().filter(l => !laidOut(l)), others = free.filter(l => !chosen.includes(l)).map(l => at(l))
  let said = !!free.length
  const ls = chosen.filter(l => free.includes(l)).map(l => at(l)), mine = new Set(chosen.flatMap(l => subtree(b, l)))
  const box = ls.length ? bounds(ls.map(x => x.t)) : null
  const still = b.layers.filter(l => l.type !== 'audio' && !mine.has(l) && !l.locked && isVisible(l, b, app.time)).map(l => bounds([seen(l)]))
  const xs = [0, b.width / 2, b.width, ...still.flatMap(s => [s.x0, (s.x0 + s.x1) / 2, s.x1])]
  const ys = [0, b.height / 2, b.height, ...still.flatMap(s => [s.y0, (s.y0 + s.y1) / 2, s.y1])]
  return (p, e) => {
    if (!said) { said = true; toast('Their frames keep these in place. Move the frames instead') }
    const from = drag!.from
    let dx = p[0] - from[0], dy = p[1] - from[1]
    if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
    app.guides = { x: null, y: null }
    if (box && !e.metaKey && !e.ctrlKey) {
      const reach = 6 / zoom()
      const sx = snap([box.x0, (box.x0 + box.x1) / 2, box.x1].map(v => v + dx), xs, reach)
      const sy = snap([box.y0, (box.y0 + box.y1) / 2, box.y1].map(v => v + dy), ys, reach)
      if (!(e.shiftKey && dx === 0)) { dx += sx.by; app.guides.x = sx.at }
      if (!(e.shiftKey && dy === 0)) { dy += sy.by; app.guides.y = sy.at }
    }
    return [...ls, ...others].flatMap(({ l, t }) => {
      // In a tilted frame it keeps to the frame's own plane.
      const a = untilted(t, from), z = untilted(t, [from[0] + dx, from[1] + dy])
      return put(l, { center: [t.center[0] + z[0] - a[0], t.center[1] + z[1] - a[1]] }, t)
    })
  }
}
const movable = () => tops(board()!, selected()).filter(l => !l.locked && l.type !== 'audio')
/** The same, on every board. */
const carried = () => chosenTops().filter(l => !l.locked && l.type !== 'audio')
/** Whether what is picked is on more boards than one. */
const spans = () => chosen().length > selected().length
const boxed = (ls: Layer[]): Box => { const r = bounds(ls.map(seen)); return { center: [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], size: [r.x1 - r.x0, r.y1 - r.y0], anchor: [0.5, 0.5], rotation: 0, scale: 1 } }
const laidOut = (l: Layer) => boardOf(l.id)?.layers.find(f => f.id === l.parent)?.layout

/** A change of place on the board, as the layer's own frame has it. */
function put(l: Layer, g: { center?: Point; size?: Point; crop?: any; rotation?: number }, t: Layer, rest: object = {}) {
  const p: any = { ...g, ...rest }
  if (g.size) p.size = g.size.map(round)
  if (g.center) p.center = within({ ...t, ...g, center: g.center }, l.parent).center.map(round)
  if (g.rotation !== undefined) p.rotation = round(within({ ...t, rotation: g.rotation }, l.parent).rotation)
  return change(l, p)
}

/** In a layout a drag changes the order, not the place. */
function shuffling(l: Layer): Drag['move'] {
  const b = board()!, f = b.layers.find(x => x.id === l.parent)!, i = f.layout!.flow === 'column' ? 1 : 0
  const others = b.layers.filter(x => x.parent === f.id && x !== l).map(x => ({ id: x.id, mid: now(x).center[i] }))
  return p => {
    const local = within({ ...seen(l), center: untilted(seen(l), p) }, f.id).center[i], next = others.find(o => o.mid > local), last = others.at(-1)
    return next ? [{ op: 'place', layers: [l.id], before: next.id }] : last ? [{ op: 'place', layers: [l.id], after: last.id }] : []
  }
}

/** Let go wholly inside a frame, a layer goes into it; let go outside its own, it comes out. */
function dropping(): Drag['drop'] {
  const b = board()!, ls = movable()
  if (!ls.length || spans() || ls.some(l => l.parent !== ls[0]!.parent)) return
  const mine = ls.flatMap(l => subtree(b, l)).map(l => l.id), was = ls[0]!.parent
  return p => {
    const b = board()!, moved = b.layers.filter(l => ls.some(x => x.id === l.id))
    const held = !!laidOut(moved[0]!), points = moved.flatMap(l => corners(seen(l))), over = deepest(p, b.layers.filter(l => mine.includes(l.id)), 'frame'), home = ancestors(b, moved[0]!)
    // The innermost it is wholly inside, so brushing over a frame does not lose something in it.
    const f = over && [over, ...ancestors(b, over)].find(f => home.includes(f) || (!f.mask && (held || points.every(q => hits(seen(f), q)))))
    if ((f?.id ?? null) === was) return []
    const to = f?.id ?? null, edits = moveInto(b, moved, { in: to })
    // Where the pointer has gone, not where a layout has kept it.
    if (held && !f?.layout) for (const e of edits) if (e.op === 'set') e.props.center = within({ ...seen(moved[0]!), center: p }, to).center
    toast(f ? `Moved into ${f.name}` : `Moved out of ${b.layers.find(l => l.id === was)?.name ?? 'its frame'}`)
    return edits
  }
}
const round = (v: number) => Math.round(v * 10) / 10

function resizing(l: Layer, h: Handle): Drag['move'] {
  const t = seen(l), picture = (l.type === 'image' && !l.slice) || l.type === 'video'
  return (p, e) => {
    // ⇧ keeps the proportions, ⌥ the middle. A picture keeps its proportions by the corners anyway.
    const keep = e.shiftKey || (picture && h[0] && h[1])
    const r = resize(t, h, p, !!keep, e.altKey)
    // Pulled to a size, it no longer takes its size from what is in it.
    const rest: any = {}
    if (l.type === 'text' && l.fit !== 'box' && (h[1] || l.fit === 'width')) rest.fit = h[1] ? 'box' : 'height'
    if (l.layout) { const { hug } = l.layout, w = !h[0] && ['both', 'width'].includes(hug), ht = !h[1] && ['both', 'height'].includes(hug); rest.layout = { hug: w ? ht ? 'both' : 'width' : ht ? 'height' : 'none' } }
    if (laidOut(l)) return change(l, { size: r.size.map(round), ...rest, ...(h[0] ? { fillWidth: false } : {}), ...(h[1] ? { fillHeight: false } : {}) })
    return put(l, { size: r.size, center: r.center }, t, rest)
  }
}

/** Several at once, in proportion. Those on other boards grow as much, each board's by the same corner. */
function enlarging(h: Handle): Drag['move'] {
  const here = boxed(movable())
  const groups = (doc()?.boards ?? []).map(b => carried().filter(l => b.layers.includes(l))).filter(ls => ls.length)
    .map(ls => ({ box: boxed(ls), ls: ls.map(l => ({ ...at(l), scale: now(l).scale })) }))
  return (p, e) => {
    const by = Math.max(resize(here, h, p, true, e.altKey).size[0] / here.size[0], 0.02)
    return groups.flatMap(({ box, ls }) => {
      const spot = e.altKey ? box.center : handlePoint(box, [-h[0], -h[1]] as Handle)
      return ls.flatMap(({ l, t, scale }) => {
        if (!app.recording) return [{ op: 'resize', layer: l.id, by, around: within({ ...box, center: spot, size: [0, 0] as Point }, l.parent).center }]
        // Animated, it is the scale that has keys.
        const v = pivot(t), g = [0, 1].map(i => t.center[i]! + (v[i]! - spot[i]!) * (by - 1)) as Point
        return put(l, { center: g }, t, { scale: Math.round(scale * by * 1000) / 1000 })
      })
    })
  }
}

/** Crop: the handles move the box over the picture, and a drag slides the picture under the box. */
function cropping(l: Layer, h: Handle | null): Drag['move'] {
  const t = seen(l), c = visibleCrop(t)
  return (p, e) => {
    if (!h) return change(l, { crop: slideCrop(t, c, drag!.from, p) })
    const r = resizeCrop(t, c, h, p, e.shiftKey, e.altKey)
    return put(l, { crop: r.crop, size: r.size, center: r.center }, t)
  }
}
/** The whole of a picture, with what its crop hides. */
const whole = (l: Layer): Layer => ({ ...l, ...uncropped(l) })
/** The arrows, while cropping: the picture moves and the box stays. */
export function slide(dx: number, dy: number) {
  const l = selected()[0]
  if (!l) return
  const t = seen(l), [x, y] = t.center
  commit(change(l, { crop: slideCrop(t, visibleCrop(t), [x, y], [x + dx, y + dy]) }))
}
export function crop() {
  const l = selected()[0]
  if (l?.slice && !app.cropping) return toast('A sliced picture cannot be cropped. Change its sizing to Fill first.')
  app.cropping = app.cropping || !l || l.locked || !['image', 'video'].includes(l.type) ? null : l.id
  if (app.cropping) toast('Drag the picture to move it inside the crop')
  changed()
}

function rotating(l: Layer, from: Point): Drag['move'] {
  const t = seen(l), [cx, cy] = pivot(t)
  const angle = (p: Point) => Math.atan2(p[1] - cy, p[0] - cx) * 180 / Math.PI
  return (p, e) => {
    let turn = angle(p) - angle(from)
    turn -= Math.round(turn / 360) * 360
    let r = t.rotation + turn
    r = e.shiftKey ? Math.round(r / 15) * 15 : Math.abs(r - Math.round(r / 90) * 90) < 2 ? Math.round(r / 90) * 90 : Math.round(r * 10) / 10
    return put(l, { rotation: r }, t)
  }
}

// MARK: typing

/** The words are edited where they sit, in their own type; the canvas hides the layer meanwhile. */
export function type(l: Layer) {
  if (l.locked) return
  app.editing = l.id
  words.textContent = l.text
  editor.hidden = false
  placeEditor()
  words.focus()
  getSelection()!.selectAllChildren(words)
  changed()
}
function placeEditor() {
  const raw = selected().find(l => l.id === app.editing)
  if (!raw) { editor.hidden = true; app.editing = null; return }
  const l = seen(raw), k = zoom(), r = canvas.getBoundingClientRect(), s = stage.getBoundingClientRect()
  const [x, y] = toBoard(l, [0, 0])
  Object.assign(editor.style, {
    left: r.left - s.left + x * k + 'px', top: r.top - s.top + y * k + 'px', width: l.size[0] + 'px', height: l.size[1] + 'px',
    transform: `translate(-50%, -50%) rotate(${l.rotation}deg) scale(${l.scale * k})`,
  })
  if (tilted(l) || l.outer) {
    const [a, b, c, d, e, f, g, h, i] = matrix(l)
    Object.assign(editor.style, { left: r.left - s.left + 'px', top: r.top - s.top + 'px', transform: `translate(-50%, -50%) scale(${k}) matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].join()})` })
  }
  Object.assign(words.style, {
    font: `${l.weight} ${l.fontSize}px/${l.lineHeight} "${l.font}", Inter`, color: l.textColor, textAlign: l.align,
    letterSpacing: l.letterSpacing / 100 + 'em', whiteSpace: l.fit === 'width' ? 'pre' : '',
  })
}
export function finishTyping(keep = true) {
  if (!app.editing) return
  const l = selected().find(l => l.id === app.editing), text = words.innerText.replace(/\n$/, '')
  app.editing = null
  editor.hidden = true
  words.blur()
  // Emptied out, a text layer is a layer nobody can see or pick up again.
  if (keep && l && !text.trim()) commit([{ op: 'delete', layer: l.id }])
  else if (keep && l && text !== l.text) commit([{ op: 'set', layer: l.id, props: { text, ...(l.name === l.text.slice(0, 40) ? { name: text.slice(0, 40) } : {}) } }])
  else changed()
}
words.addEventListener('keydown', e => {
  e.stopPropagation()
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); finishTyping() }
})
words.addEventListener('blur', () => finishTyping())
