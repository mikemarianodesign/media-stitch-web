// Where the board is on the canvas, and how big: fitted until someone zooms or pans.

import { bounds } from '../core/geometry.ts'
import { board, seen, selected } from './state.ts'

const stage = document.getElementById('stage')!, rect = document.getElementById('board')!
const picker = document.getElementById('zoom') as HTMLSelectElement
const LEAST = 0.02, MOST = 16
/** Clear space round a fitted board; the toolbar is at the bottom. */
const EDGE = 20, FOOT = 76

/** Screen points per board point, and where the board's top-left is on the stage. */
export const view = { k: 1, x: 0, y: 0, fitted: true, width: 0, height: 0 }
let moved = () => {}

/** Call when the stage or the board has changed size. */
export function place() {
  const b = board(), W = stage.clientWidth, H = stage.clientHeight
  if (!b || !W || !H) return
  // What was in the middle stays there when a panel is resized.
  if (view.width) { view.x += (W - view.width) / 2; view.y += (H - view.height) / 2 }
  view.width = W; view.height = H
  if (view.fitted) show({ x0: 0, y0: 0, x1: b.width, y1: b.height })
  // Some of the board is always in sight, or it could be lost.
  const w = b.width * view.k, h = b.height * view.k, keep = 60
  view.x = Math.min(Math.max(view.x, keep - w), W - keep)
  view.y = Math.min(Math.max(view.y, keep - h), H - keep)
  const dot = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio
  view.x = dot(view.x); view.y = dot(view.y)
  Object.assign(rect.style, { left: view.x + 'px', top: view.y + 'px', width: w + 'px', height: h + 'px' })
  picker.options[0]!.textContent = `${Math.round(view.k * 100)}%`
  picker.selectedIndex = 0
}
function show(r: { x0: number; y0: number; x1: number; y1: number }) {
  const W = view.width - EDGE * 2, H = view.height - EDGE - FOOT
  view.k = Math.min(Math.max(Math.min(W / (r.x1 - r.x0), H / (r.y1 - r.y0)), LEAST), MOST)
  view.x = EDGE + W / 2 - (r.x0 + r.x1) / 2 * view.k
  view.y = EDGE + H / 2 - (r.y0 + r.y1) / 2 * view.k
}

export function fitBoard() { view.fitted = true; place(); moved() }
export function fitSelection() {
  const ls = selected().filter(l => l.type !== 'audio')
  if (!ls.length) return fitBoard()
  view.fitted = false
  show(bounds(ls.map(seen)))
  place(); moved()
}
/** The point given, or else the middle, stays where it is. */
export function zoomTo(k: number, x = view.width / 2, y = (view.height - FOOT + EDGE) / 2) {
  const to = Math.min(Math.max(k, LEAST), MOST), by = to / view.k
  view.x = x - (x - view.x) * by; view.y = y - (y - view.y) * by
  view.k = to
  view.fitted = false
  place(); moved()
}
export const zoomBy = (by: number) => zoomTo(view.k * by)
function pan(dx: number, dy: number) { view.x += dx; view.y += dy; view.fitted = false; place(); moved() }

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
    const held = space && e.button === 0 && !(e.target as Element).closest('#tools')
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

  picker.onchange = () => {
    const v = picker.value
    if (v === 'fit') fitBoard()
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
    : !mod && e.shiftKey && e.code === 'Digit1' ? fitBoard
    : !mod && e.shiftKey && e.code === 'Digit2' ? fitSelection : null
  run?.()
  return !!run
}
