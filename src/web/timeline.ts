// The rows under the canvas: what is on the board, and when.

import { nearestBeat } from '../core/beat.ts'
import { quantize } from '../core/keyframes.ts'
import { layerEnd, shownMedia, subtree, type Board, type Layer } from '../core/model.ts'
import { icon } from './icons.ts'
import { dropOn, fold, listed, type Row } from './tree.ts'
import { app, board, change, changed, commit, drop, preview, rewind, select } from './state.ts'

export const TYPE_ICON: Record<Layer['type'], string> = { text: 'title', rectangle: 'crop_square', ellipse: 'circle', path: 'gesture', image: 'image', video: 'movie', audio: 'music_note', frame: 'tag' }
/** An SVG is drawn with its own icon: it stays sharp at any size, and that is worth knowing before exporting it big. */
export const isVector = (l: Layer) => l.type === 'image' && !!shownMedia(l)?.toLowerCase().endsWith('.svg')
export const layerIcon = (l: Layer) => isVector(l) ? 'vector' : TYPE_ICON[l.type]

const rows = document.getElementById('rows')!, pane = document.getElementById('timeline')!, ruler = document.getElementById('ruler')!
let shownID = ''
let seek = (_: number) => {}
let pause = () => {}

export function timeline() {
  const b = board(); if (!b) return
  if (b.id !== zoomedBoard) { zoomedBoard = b.id; zoomTime(1) } else if (zoom > most()) zoomTime(most())
  if (rows.querySelector('input')) return
  // Topmost layer first, as layers lists read.
  rows.replaceChildren(...listed(b).map(r => row(r, b)))
  // Picked on the canvas, a layer's row may be out of sight.
  const [id = ''] = app.selection
  if (id !== shownID) { shownID = id; if (!drag) { const x = pane.scrollLeft; rows.querySelector('.row.on')?.scrollIntoView({ block: 'nearest' }); pane.scrollLeft = x } }
}

// MARK: zooming. 1 shows the whole board; past that the lanes are wider than the panel and it scrolls.

let zoom = 1, zoomedBoard = '', shownTime = 0
/** Where the lanes show: from the end of the names to the panel's right edge. */
function lanes() {
  const p = pane.getBoundingClientRect(), left = p.left + document.getElementById('corner')!.offsetWidth + 10
  return { left, width: Math.max(p.left + pane.clientWidth - 14 - left, 1) }
}
/** As far as a frame being 12 points wide. */
const most = () => Math.max(board()!.duration * 30 * 12 / lanes().width, 1)
const headX = () => ruler.getBoundingClientRect().left + app.time / board()!.duration * ruler.clientWidth

/** What is at `x` stays there. Without one that is the playhead, or the middle when it is out of sight. */
function zoomTime(to: number, x?: number) {
  const b = board(); if (!b) return
  to = Math.min(Math.max(to, 1), most())
  const { left, width } = lanes(), head = headX()
  x = Math.min(Math.max(x ?? (head >= left && head <= left + width ? head : left + width / 2), left), left + width)
  const at = (x - ruler.getBoundingClientRect().left) / ruler.clientWidth
  zoom = to
  pane.style.setProperty('--zoom', String(zoom))
  pane.scrollLeft += ruler.getBoundingClientRect().left + at * ruler.clientWidth - x
  const set = (id: string, off: boolean) => { (document.getElementById(id) as HTMLButtonElement).disabled = off }
  set('timeout', zoom <= 1); set('timefit', zoom <= 1); set('timein', zoom >= most())
}

/** Keeps a playhead that has moved in sight: a page at a time while it plays, only just while it is dragged. */
export function follow() {
  if (app.time === shownTime) return
  shownTime = app.time
  if (zoom <= 1 || !board()) return
  const { left, width } = lanes(), head = headX()
  if (head < left) pane.scrollLeft += head - left
  else if (head > left + width) pane.scrollLeft += app.playing ? head - left : head - left - width
}

function el(tag: string, cls: string, data: Record<string, string> = {}) {
  const e = document.createElement(tag)
  e.className = cls
  Object.assign(e.dataset, data)
  return e
}

function row({ l, depth, folds }: Row, b: Board) {
  const r = el('div', 'row' + (app.selection.has(l.id) ? ' on' : '') + (l.hidden ? ' off' : ''), { id: l.id })
  const name = el('span', 'name'), track = el('div', 'track')
  const words = document.createElement('span')
  words.textContent = l.name
  name.style.setProperty('--depth', String(depth))
  name.append(...(folds ? [fold(l)] : []), icon(layerIcon(l)), words)
  const toggle = (prop: 'hidden' | 'locked', on: string, off: string, title: string) => {
    const t = el('button', 'toggle' + (l[prop] ? ' set' : ''), { toggle: prop }) as HTMLButtonElement
    t.append(icon(l[prop] ? on : off))
    t.title = t.ariaLabel = `${title} ${l.name}`
    return t
  }
  const x = (t: number) => Math.min(t / b.duration, 1) * 100 + '%'
  const bar = el('div', `bar ${l.type}`, { grab: 'bar' })
  bar.style.left = x(l.start)
  bar.style.width = `calc(${x(layerEnd(l, b))} - ${x(l.start)})`
  bar.append(el('i', 'edge', { grab: 'start' }), el('i', 'edge end', { grab: 'end' }))
  track.append(bar, ...l.keys.filter(k => k.time <= b.duration).map(k => {
    const on = app.key?.layer === l.id && Math.abs(app.key.time - k.time) < 0.01
    const d = el('i', 'key' + (on ? ' on' : ''), { grab: 'key', time: String(k.time) })
    d.style.left = x(k.time)
    d.title = `${Object.keys(k.values).join(', ')} at ${k.time.toFixed(2)} s`
    return d
  }))
  const side = el('div', 'side')
  side.append(name, toggle('hidden', 'visibility_off', 'visibility', l.hidden ? 'Show' : 'Hide'), toggle('locked', 'lock', 'lock_open', l.locked ? 'Unlock' : 'Lock'))
  r.append(side, track)
  return r
}

// MARK: dragging. The rows are rebuilt as a drag goes, so the gesture belongs to their container.

interface Drag { kind: string; l: Layer; x: number; from: number; y: number; time: number; moved: boolean; edits: any[]; keyTo: number; list: Layer[] }
let drag: Drag | null = null

export function startTimeline(hooks: { seek(t: number): void; pause(): void }) {
  seek = hooks.seek; pause = hooks.pause
  document.getElementById('timein')!.onclick = () => zoomTime(zoom * 1.5)
  document.getElementById('timeout')!.onclick = () => zoomTime(zoom / 1.5)
  document.getElementById('timefit')!.onclick = () => zoomTime(1)
  // Two fingers scroll it by themselves. A pinch, or a wheel with Command or Control, zooms.
  pane.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    zoomTime(zoom * Math.exp(-Math.min(Math.max(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -25), 25) * 0.01), e.clientX)
  }, { passive: false })
  new ResizeObserver(() => { if (board()) zoomTime(zoom) }).observe(pane)
  rows.addEventListener('pointerdown', e => {
    if (e.button || (e.target as Element).closest('input, .fold')) return
    const t = e.target as HTMLElement, id = t.closest<HTMLElement>('.row')?.dataset.id, b = board()
    ;(document.activeElement as HTMLElement | null)?.blur()
    const l = b?.layers.find(l => l.id === id)
    if (!l) { if (!id) select([]); return }
    if (t.dataset.toggle) return
    pause()
    if (e.shiftKey || e.metaKey || e.ctrlKey) { select([l.id], true); return }
    select([l.id])
    const kind = t.dataset.grab ?? (t.closest('.name') ? 'name' : '')
    if (!kind) return
    const time = Number(t.dataset.time ?? 0)
    if (kind === 'key') { app.key = { layer: l.id, time }; seek(time) }
    drag = { kind, l, x: e.clientX, from: pane.scrollLeft, y: e.clientY, time, moved: false, edits: [], keyTo: time, list: kind === 'name' ? listed(b!).map(r => r.l) : [] }
    rows.setPointerCapture(e.pointerId)
  })
  rows.addEventListener('pointermove', e => {
    if (!drag) return
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return
    drag.moved = true
    const b = board()!, w = rows.querySelector('.track')!.getBoundingClientRect().width
    const free = (e.clientX - drag.x + pane.scrollLeft - drag.from) / w * b.duration, edge = drag.kind === 'key' ? drag.time : drag.kind === 'end' ? layerEnd(drag.l, b) : drag.l.start
    // A beat close by draws it in, unless Command or Control is held.
    const onto = b.beat && drag.kind !== 'name' && !e.metaKey && !e.ctrlKey ? nearestBeat(b.beat, edge + free) : null
    const by = onto !== null && onto >= 0 && onto <= b.duration && Math.abs(onto - edge - free) / b.duration * w < 6 ? quantize(onto) - edge : quantize(free)
    drag.edits = retime(drag, by, b)
    if (drag.kind === 'name') { rewind(); drag.edits = reorder(drag, e.clientY) }
    if (drag.kind === 'key') app.key = { layer: drag.l.id, time: drag.keyTo }
    preview(drag.edits)
  })
  const end = (keep: boolean) => {
    const d = drag
    drag = null
    if (!d?.moved) return
    if (!keep) { app.key = null; drop(); return }
    commit(d.edits)
    if (d.kind === 'key') seek(d.keyTo)
  }
  rows.addEventListener('pointerup', () => end(true))
  rows.addEventListener('pointercancel', () => end(false))
  rows.addEventListener('click', e => {
    const t = e.target as HTMLElement, prop = t.dataset.toggle
    const l = board()?.layers.find(l => l.id === t.closest<HTMLElement>('.row')?.dataset.id)
    if (prop && l) commit([{ op: 'set', layer: l.id, props: { [prop]: !(l as any)[prop] } }])
  })
  rows.addEventListener('dblclick', e => {
    const t = e.target as HTMLElement
    const r = (document.elementFromPoint(e.clientX, e.clientY) ?? t).closest<HTMLElement>('.row')
    const l = board()?.layers.find(l => l.id === r?.dataset.id), name = r?.querySelector<HTMLElement>('.name')
    if (!l || !name || e.clientX > name.getBoundingClientRect().right) return
    rename(l, name)
  })
}

/** Moving the body carries the keys; moving an end only changes how long it is on screen. */
function retime(d: Drag, by: number, b: Board): any[] {
  const { l } = d, end = layerEnd(l, b), f = 1 / 30
  switch (d.kind) {
    case 'bar': return [{ op: 'shift', layer: l.id, by }]
    case 'start': {
      let start = Math.min(Math.max(l.start + by, 0), end - f)
      if (l.type !== 'video' && l.type !== 'audio') return change0(l, { start })
      // A clip's head is trimmed, so what is left stays where it was. It cannot begin before its footage.
      start = Math.max(start, l.start - l.trimStart / l.speed)
      return change0(l, { start, trimStart: Math.max(l.trimStart + (start - l.start) * l.speed, 0) })
    }
    case 'end': {
      const to = Math.min(Math.max(end + by, l.start + f), b.duration)
      return change0(l, { end: to })
    }
    case 'key': {
      const to = quantize(Math.min(Math.max(d.time + by, 0), b.duration))
      d.keyTo = to
      return [{ op: 'moveKey', layer: l.id, time: d.time, to }]
    }
  }
  return []
}
const change0 = (l: Layer, props: any) => [{ op: 'set', layer: l.id, props }]

function reorder(d: Drag, y: number): any[] {
  const all = [...rows.querySelectorAll<HTMLElement>('.row')], n = all.length
  const top = all[0]!.getBoundingClientRect().top, h = all[0]!.getBoundingClientRect().height
  const b = board()!, at = Math.min(Math.max(Math.floor((y - top) / h), 0), n - 1)
  // Measured against the list as it was when the drag began.
  const target = d.list[at], from = d.list.indexOf(d.l)
  if (!target || subtree(b, d.l).some(x => x.id === target.id)) return []
  return dropOn(b, [d.l], target, at < from ? 'above' : 'below')
}

export function rename(l: Layer, name: HTMLElement) {
  const input = document.createElement('input')
  input.value = l.name
  let done = false
  const finish = (keep: boolean) => {
    if (done) return
    done = true
    const v = input.value.trim()
    input.remove()
    if (keep && v && v !== l.name) commit([{ op: 'set', layer: l.id, props: { name: v } }])
    else changed()
  }
  input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false) }
  input.onblur = () => finish(true)
  name.replaceChildren(input)
  input.select()
}
