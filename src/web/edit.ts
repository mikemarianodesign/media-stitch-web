// Working on the canvas: pick, move, resize, rotate, and type.

import { isVisible, type Layer } from '../core/model.ts'
import { resizeCrop, slideCrop, visibleCrop, bounds, corners, handlePoint, hits, pivot, resize, snap, toBoard, type Handle, type Point } from '../core/geometry.ts'
import { app, board, change, changed, commit, drop, now, preview, select, selected } from './state.ts'

const HANDLES: Handle[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const NS = 'http://www.w3.org/2000/svg'
const stage = document.getElementById('stage')!, canvas = document.getElementById('canvas')!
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
  const ls = selected().filter(l => l.type !== 'audio').map(now)
  const over = b.layers.find(l => l.id === app.hover && l.type !== 'audio' && !app.selection.has(l.id) && isVisible(l, b, app.time))
  if (over) add('polygon', { points: corners(now(over)).map(p => px(p).join()).join(' '), class: 'outline' })
  for (const l of ls) add('polygon', { points: corners(l).map(p => px(p).join()).join(' '), class: 'outline' })
  if (ls.length !== 1 || ls[0]!.locked) return
  const l = ls[0]!
  const top = px(handlePoint(l, [0, -1])), a = (l.rotation - 90) * Math.PI / 180
  const knob: Point = [top[0] + Math.cos(a) * 24, top[1] + Math.sin(a) * 24]
  if (!app.cropping) add('line', { x1: top[0], y1: top[1], x2: knob[0], y2: knob[1], class: 'outline' })
  if (!app.cropping) add('circle', { cx: knob[0], cy: knob[1], r: 6, class: 'knob', 'data-rotate': 1 })
  for (const h of HANDLES) {
    const [x, y] = px(handlePoint(l, h)), n = h[0] && h[1] ? 9 : 7
    const angle = Math.atan2(h[1], h[0]) * 180 / Math.PI + l.rotation
    const cursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(angle / 45) % 4) + 4) % 4]
    add('rect', { x: x - n / 2, y: y - n / 2, width: n, height: n, class: 'handle', 'data-handle': h.join(), style: `cursor:${cursor}` })
  }
}

// MARK: dragging

function pick(p: Point): Layer | undefined {
  const b = board()
  return b?.layers.findLast(l => l.type !== 'audio' && !l.locked && isVisible(l, b, app.time) && now(l).opacity > 0.01 && hits(now(l), p))
}

interface Drag { move(p: Point, e: PointerEvent): any[]; click?(): void; from: Point; x: number; y: number; travelled: boolean; edits: any[] }
let drag: Drag | null = null

export function startEditing(pause: () => void) {
  stage.addEventListener('pointerdown', e => {
    if (e.button || editor.contains(e.target as Node) || (e.target as Element).closest('#tools')) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    finishTyping()
    pause()
    const b = board(); if (!b) return
    const p = point(e), target = e.target as Element
    const handle = target.getAttribute('data-handle'), only = selected()[0]
    const base = { from: p, x: e.clientX, y: e.clientY, travelled: false, edits: [] }
    if (app.cropping && only) {
      if (handle) drag = { ...base, move: cropping(only, handle.split(',').map(Number) as Handle) }
      else if (hits(now(only), p)) drag = { ...base, move: cropping(only, null) }
      else { app.cropping = null; changed(); return }
    } else if (handle && only) drag = { ...base, move: resizing(only, handle.split(',').map(Number) as Handle) }
    else if (target.hasAttribute('data-rotate') && only) drag = { ...base, move: rotating(only, p) }
    else {
      const hit = pick(p)
      const add = e.shiftKey || e.metaKey || e.ctrlKey
      const inside = selected().some(l => !l.locked && hits(now(l), p))
      let click: (() => void) | undefined
      if (!hit && !inside) { if (!add) select([]) ; return }
      // A press inside the selection may be the start of moving it, even under something else;
      // only a click that goes nowhere picks what is on top.
      if (inside && !add) click = () => hit && select([hit.id])
      else if (hit) select([hit.id], add)
      drag = { ...base, click, move: moving() }
    }
    stage.setPointerCapture(e.pointerId)
  })
  stage.addEventListener('pointermove', e => {
    if (!drag) return
    // A click is a drag of no length, and must not move anything.
    if (!drag.travelled && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return
    drag.travelled = true
    drag.edits = drag.move(point(e), e)
    preview(drag.edits)
  })
  const end = (keep: boolean) => {
    const d = drag
    drag = null
    app.guides = { x: null, y: null }
    if (!d) return
    if (d.travelled && keep) commit(d.edits)
    else { drop(); if (keep) d.click?.() }
    changed()
  }
  stage.addEventListener('pointerup', () => end(true))
  stage.addEventListener('pointercancel', () => end(false))
  addEventListener('keydown', e => { if (e.key === 'Escape' && drag) { end(false); e.stopImmediatePropagation() } }, true)
  stage.addEventListener('dblclick', e => {
    if ((e.target as Element).closest('#tools')) return
    const hit = pick(point(e))
    if (app.cropping) { app.cropping = null; changed(); return }
    if (hit?.type === 'image' || hit?.type === 'video') { select([hit.id]); crop() }
    if (hit?.type === 'text') { select([hit.id]); type(hit) }
  })
}

const at = (l: Layer, t = now(l)) => ({ l, t })

function moving(): Drag['move'] {
  const ls = selected().filter(l => !l.locked && l.type !== 'audio').map(l => at(l)), b = board()!
  const box = ls.length ? bounds(ls.map(x => x.t)) : null
  const still = b.layers.filter(l => l.type !== 'audio' && !app.selection.has(l.id) && !l.locked && isVisible(l, b, app.time)).map(l => bounds([now(l)]))
  const xs = [0, b.width / 2, b.width, ...still.flatMap(s => [s.x0, (s.x0 + s.x1) / 2, s.x1])]
  const ys = [0, b.height / 2, b.height, ...still.flatMap(s => [s.y0, (s.y0 + s.y1) / 2, s.y1])]
  return (p, e) => {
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
    return ls.flatMap(({ l, t }) => change(l, { center: [round(t.center[0] + dx), round(t.center[1] + dy)] }))
  }
}
const round = (v: number) => Math.round(v * 10) / 10

function resizing(l: Layer, h: Handle): Drag['move'] {
  const t = now(l), picture = l.type === 'image' || l.type === 'video'
  return (p, e) => {
    const keep = h[0] && h[1] ? picture !== e.shiftKey : e.shiftKey
    const r = resize(t, h, p, !!keep, e.altKey)
    return change(l, { size: r.size.map(round), center: r.center.map(round) })
  }
}

/** Crop: the handles move the box over the picture, and a drag slides the picture under the box. */
function cropping(l: Layer, h: Handle | null): Drag['move'] {
  const t = now(l), c = visibleCrop(t)
  return p => {
    if (!h) return change(l, { crop: slideCrop(t, c, drag!.from, p) })
    const r = resizeCrop(t, c, h, p)
    return change(l, { crop: r.crop, size: r.size, center: r.center })
  }
}
export function crop() {
  const l = selected()[0]
  app.cropping = app.cropping || !l || l.locked || !['image', 'video'].includes(l.type) ? null : l.id
  changed()
}

function rotating(l: Layer, from: Point): Drag['move'] {
  const t = now(l), [cx, cy] = pivot(t)
  const angle = (p: Point) => Math.atan2(p[1] - cy, p[0] - cx) * 180 / Math.PI
  return (p, e) => {
    let turn = angle(p) - angle(from)
    turn -= Math.round(turn / 360) * 360
    let r = t.rotation + turn
    r = e.shiftKey ? Math.round(r / 15) * 15 : Math.abs(r - Math.round(r / 90) * 90) < 2 ? Math.round(r / 90) * 90 : Math.round(r * 10) / 10
    return change(l, { rotation: r })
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
  const l = now(raw), k = zoom(), r = canvas.getBoundingClientRect(), s = stage.getBoundingClientRect()
  const [x, y] = toBoard(l, [0, 0])
  Object.assign(editor.style, {
    left: r.left - s.left + x * k + 'px', top: r.top - s.top + y * k + 'px', width: l.size[0] + 'px', height: l.size[1] + 'px',
    transform: `translate(-50%, -50%) rotate(${l.rotation}deg) scale(${l.scale * k})`,
  })
  Object.assign(words.style, {
    font: `${l.weight} ${l.fontSize}px/${l.lineHeight} "${l.font}", Inter`, color: l.textColor, textAlign: l.align,
    letterSpacing: l.letterSpacing / 100 + 'em',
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
