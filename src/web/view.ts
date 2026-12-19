// Where the boards are on the canvas, and how big: fitted until someone zooms or pans.
// They stand in a row. The one being worked on is placed by the view, and the rest beside it.

import { bounds } from '../core/geometry.ts'
import type { Board } from '../core/model.ts'
import { board, doc, seen, selected } from './state.ts'

const stage = document.getElementById('stage')!, rect = document.getElementById('board')!
const picker = document.getElementById('zoom') as HTMLSelectElement
const LEAST = 0.02, MOST = 16
/** Clear space round a fitted board; the toolbar is at the bottom. */
const EDGE = 20, FOOT = 76

/** Screen points per board point, and where the board's top-left is on the stage. */
export const view = { k: 1, x: 0, y: 0, fitted: 'all' as 'all' | 'board' | null, width: 0, height: 0 }
let moved = () => {}
/** Between two boards, in board points. */
const GAP = 120
/** Where each board is, measured from the one being worked on. */
export function row(): { b: Board; x: number }[] {
  let x = 0
  const all = (doc()?.boards ?? []).map(b => { const at = { b, x }; x += b.width + GAP; return at })
  const here = all.find(r => r.b === board())?.x ?? 0
  return all.map(r => ({ b: r.b, x: r.x - here }))
}
/** The board at a point of the one being worked on. */
export const boardAt = ([x, y]: [number, number]) => row().find(r => x >= r.x && x <= r.x + r.b.width && y >= 0 && y <= r.b.height)
/** Work on another board without anything on the canvas moving. */
export function carryOver(from: string) {
  const r = row().find(r => r.b.id === from)
  if (r) view.x -= r.x * view.k
  return !!r
}
function everything() {
  const all = row(), last = all.at(-1)!
  return { x0: all[0]!.x, y0: 0, x1: last.x + last.b.width, y1: Math.max(...all.map(r => r.b.height)) }
}

/** Call when the stage or the board has changed size. */
export function place() {
  const b = board(), W = stage.clientWidth, H = stage.clientHeight
  if (!b || !W || !H) return
  // What was in the middle stays there when a panel is resized.
  if (view.width) { view.x += (W - view.width) / 2; view.y += (H - view.height) / 2 }
  view.width = W; view.height = H
  const all = everything()
  if (view.fitted) show(view.fitted === 'all' ? all : { x0: 0, y0: 0, x1: b.width, y1: b.height })
  // Some of the boards are always in sight, or they could be lost.
  const w = b.width * view.k, h = b.height * view.k, keep = 60
  view.x = Math.min(Math.max(view.x, keep - all.x1 * view.k), W - keep - all.x0 * view.k)
  view.y = Math.min(Math.max(view.y, keep - all.y1 * view.k), H - keep)
  const dot = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio
  view.x = dot(view.x); view.y = dot(view.y)
  Object.assign(rect.style, { left: view.x + 'px', top: view.y + 'px', width: w + 'px', height: h + 'px' })
  label()
  picker.options[0]!.textContent = `${Math.round(view.k * 100)}%`
  picker.selectedIndex = 0
}
/** Each board's name above it, and a shadow under it. With one board there is nothing to tell apart. */
const sheets = document.getElementById('sheets')!, names = document.getElementById('names')!
function label() {
  const all = row(), many = all.length > 1
  const sync = (box: HTMLElement, tag: string) => {
    while (box.children.length > (many ? all.length : 0)) box.lastElementChild!.remove()
    while (many && box.children.length < all.length) box.append(document.createElement(tag))
  }
  sync(sheets, 'div'); sync(names, 'button')
  if (many) all.forEach(({ b, x }, i) => {
    const left = view.x + x * view.k + 'px', width = b.width * view.k + 'px'
    Object.assign((sheets.children[i] as HTMLElement).style, { left, top: view.y + 'px', width, height: b.height * view.k + 'px' })
    const n = names.children[i] as HTMLElement
    if (n.textContent !== b.name) n.textContent = b.name
    n.dataset.id = b.id
    n.ariaPressed = String(x === 0)
    Object.assign(n.style, { left, top: view.y + 'px', maxWidth: width })
  })
}
function show(r: { x0: number; y0: number; x1: number; y1: number }) {
  const top = EDGE + (row().length > 1 ? 14 : 0), W = view.width - EDGE * 2, H = view.height - top - FOOT
  view.k = Math.min(Math.max(Math.min(W / (r.x1 - r.x0), H / (r.y1 - r.y0)), LEAST), MOST)
  view.x = EDGE + W / 2 - (r.x0 + r.x1) / 2 * view.k
  view.y = top + H / 2 - (r.y0 + r.y1) / 2 * view.k
}

export function fitBoard() { view.fitted = 'board'; place(); moved() }
export function fitAll() { view.fitted = 'all'; place(); moved() }
/** The board in the middle, as big as it is. */
export function centerBoard() {
  const b = board(); if (!b) return
  view.x = (view.width - b.width * view.k) / 2
  view.y = (view.height - FOOT + EDGE - b.height * view.k) / 2
  place(); moved()
}
export function fitSelection() {
  const ls = selected().filter(l => l.type !== 'audio')
  if (!ls.length) return fitBoard()
  view.fitted = null
  show(bounds(ls.map(seen)))
  place(); moved()
}
/** The point given, or else the middle, stays where it is. */
export function zoomTo(k: number, x = view.width / 2, y = (view.height - FOOT + EDGE) / 2) {
  const to = Math.min(Math.max(k, LEAST), MOST), by = to / view.k
  view.x = x - (x - view.x) * by; view.y = y - (y - view.y) * by
  view.k = to
  view.fitted = null
  place(); moved()
}
export const zoomBy = (by: number) => zoomTo(view.k * by)
function pan(dx: number, dy: number) { view.x += dx; view.y += dy; view.fitted = null; place(); moved() }

export function startView(onMove: () => void) {
  moved = onMove
  stage.addEventListener('wheel', e => {
    e.preventDefault()
    if (space) space.used = true
    const line = e.deltaMode === 1 ? 16 : 1, r = stage.getBoundingClientRect()
    let dx = e.deltaX * line, dy = e.deltaY * line
    // A pinch arrives as a wheel with Ctrl held. A mouse's wheel steps are far bigger than a pinch's.
    if (e.ctrlKey || e.metaKey) return zoomTo(view.k * Math.exp(-Math.min(Math.max(dy, -25), 25) * 0.01), e.clientX - r.left, e.clientY - r.top)
    if (e.shiftKey && !dx) [dx, dy] = [dy, 0]
    pan(-dx, -dy)
  }, { passive: false })

  // The middle button drags the canvas, and so does any drag with Space held. Capturing, so the
  // press never reaches the layers or stops playback.
  let from: { x: number; y: number } | null = null
  stage.addEventListener('pointerdown', e => {
    const held = space && e.button === 0 && !(e.target as Element).closest('#tools, #names')
    if (e.button !== 1 && !held) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (space) space.used = true
    document.body.classList.add('panning')
    from = { x: e.clientX, y: e.clientY }
    stage.setPointerCapture(e.pointerId)
  }, true)
  stage.addEventListener('pointermove', e => {
    if (!from) return
    pan(e.clientX - from.x, e.clientY - from.y)
    from = { x: e.clientX, y: e.clientY }
  })
  const end = () => { from = null; document.body.classList.remove('panning') }
  stage.addEventListener('pointerup', end)
  stage.addEventListener('pointercancel', end)

  // Two fingers pinch and pan the canvas. One finger is the mouse, so a second one landing calls
  // off whatever the first began, and the rest of the gesture, until every finger is up, is the view's.
  const fingers = new Map<number, { x: number; y: number }>()
  let pinch: { d: number; x: number; y: number } | null = null, callingOff = false
  const middle = () => {
    const [a, b] = [...fingers.values()], r = stage.getBoundingClientRect()
    return { d: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, x: (a!.x + b!.x) / 2 - r.left, y: (a!.y + b!.y) / 2 - r.top }
  }
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.size < 2 && !pinch) return
    e.preventDefault()
    e.stopImmediatePropagation()
    callingOff = true
    if (!pinch) for (const id of fingers.keys()) if (id !== e.pointerId) stage.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch' }))
    callingOff = false
    stage.setPointerCapture(e.pointerId)
    if (fingers.size === 2) pinch = middle()
  }, true)
  stage.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (!pinch) return
    e.stopImmediatePropagation()
    if (fingers.size !== 2) return
    const m = middle()
    zoomTo(view.k * m.d / pinch.d, m.x, m.y)
    pan(m.x - pinch.x, m.y - pinch.y)
    pinch = m
  }, true)
  for (const kind of ['pointerup', 'pointercancel'] as const) stage.addEventListener(kind, e => {
    if (callingOff || !fingers.delete(e.pointerId) || !pinch) return
    e.stopImmediatePropagation()
    if (!fingers.size) pinch = null
    // With one finger left it is not a pinch, but it is still not a press.
    else if (fingers.size === 2) pinch = middle()
  }, true)

  picker.onchange = () => {
    const v = picker.value
    if (v === 'fit') fitAll()
    else if (v === 'selection') fitSelection()
    else if (v) zoomTo(Number(v))
    picker.blur()
  }
  document.getElementById('zoomin')!.onclick = () => zoomBy(1.25)
  document.getElementById('zoomout')!.onclick = () => zoomBy(0.8)
}

/** Space is two keys: a tap plays, and held it is the hand. So which it was is known on release. */
let space: { at: number; used: boolean } | null = null
const TAP = 400
export function spaceDown(e: KeyboardEvent) {
  e.preventDefault()
  if (e.repeat || space) return
  space = { at: e.timeStamp, used: false }
  document.body.classList.add('hand')
}
export function startSpace(tap: () => void) {
  const release = () => { const s = space; space = null; document.body.classList.remove('hand'); return s }
  addEventListener('keyup', e => {
    if (e.code !== 'Space' || !space) return
    e.preventDefault()   // or a focused button is clicked as well
    const s = release()!
    if (!s.used && e.timeStamp - s.at < TAP) tap()
  })
  addEventListener('blur', release)
}

/** True if the key was one of these. */
export function zoomKey(e: KeyboardEvent): boolean {
  const mod = e.metaKey || e.ctrlKey
  const run = mod && (e.key === '=' || e.key === '+') ? () => zoomBy(1.25)
    : mod && e.key === '-' ? () => zoomBy(0.8)
    : mod && e.key === '0' ? () => zoomTo(1)
    : !mod && e.shiftKey && e.code === 'Digit1' ? fitAll
    : !mod && e.shiftKey && e.code === 'Digit2' ? fitSelection : null
  run?.()
  return !!run
}
