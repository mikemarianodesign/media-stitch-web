// The panel on the left: every layer on the board, the front one first.

import { isVisible, type Layer } from '../core/model.ts'
import { overlay } from './edit.ts'
import { icon, iconButton } from './icons.ts'
import { app, board, commit, select } from './state.ts'
import { TYPE_ICON, rename } from './timeline.ts'

const list = document.getElementById('layerlist')!, find = document.getElementById('findlayer') as HTMLInputElement
const line = document.createElement('div')
line.id = 'dropline'

let key = '', shownID = ''
/** Where a ⇧-click measures from. */
let anchor = ''

const shown = (): Layer[] => {
  const q = find.value.trim().toLowerCase()
  return (board()?.layers ?? []).toReversed().filter(l => !q || l.name.toLowerCase().includes(q))
}
const rowOf = (id: string) => [...list.children].find(r => (r as HTMLElement).dataset.id === id) as HTMLElement | undefined

export function layers() {
  const b = board(), ls = shown()
  if (list.querySelector('input')) return
  // Rebuilt only when the list is different; scrubbing just dims and lights what is there.
  const next = JSON.stringify([b?.id, find.value, ls.map(l => [l.id, l.name, l.type, l.hidden, l.locked])])
  if (next !== key) { key = next; list.replaceChildren(...ls.map(row)); if (!ls.length) list.append(nothing(find.value ? 'No layers by that name' : 'No layers yet')) }
  if (!b) return
  ls.forEach((l, i) => {
    const r = list.children[i]!
    r.classList.toggle('on', app.selection.has(l.id))
    r.classList.toggle('away', !isVisible(l, b, app.time))
    r.ariaSelected = String(app.selection.has(l.id))
  })
  const [id = ''] = app.selection
  if (id !== shownID) { shownID = id; if (!drag) rowOf(id)?.scrollIntoView({ block: 'nearest' }) }
}
function nothing(text: string) { const p = document.createElement('p'); p.textContent = text; return p }

function row(l: Layer) {
  const r = document.createElement('div'), name = document.createElement('div'), words = document.createElement('span')
  r.className = 'layer' + (l.hidden ? ' off' : '')
  r.dataset.id = l.id
  r.role = 'option'
  name.className = 'name'
  words.textContent = l.name
  name.append(icon(TYPE_ICON[l.type]), words)
  const toggle = (prop: 'locked' | 'hidden', glyph: string, tip: string) => {
    const t = iconButton(glyph, `${tip} ${l.name}`, () => { commit([{ op: 'set', layer: l.id, props: { [prop]: !l[prop] } }]) })
    t.className = 'toggle' + (l[prop] ? ' set' : '')
    return t
  }
  r.append(name, toggle('locked', l.locked ? 'lock' : 'lock_open', l.locked ? 'Unlock' : 'Lock'), toggle('hidden', l.hidden ? 'visibility_off' : 'visibility', l.hidden ? 'Show' : 'Hide'))
  return r
}

/** The edits that put some layers together at a place among the rest. 0 is the back. */
export function moveTo(all: string[], ids: string[], at: number): any[] {
  const moving = all.filter(id => ids.includes(id))
  // To the front first, so the rest are in order beneath and each can be given its final place.
  return [...moving.map(layer => ({ op: 'order', layer, to: 'front' })), ...moving.map((layer, i) => ({ op: 'order', layer, index: at + i }))]
}

// MARK: pressing and dragging

let drag: { id: string; y: number; moved: boolean; collapse: boolean; gap: number | null } | null = null

export function startLayers(pause: () => void) {
  find.oninput = () => layers()
  find.onkeydown = e => { if (e.key === 'Escape') { find.value = ''; find.blur(); layers() } }
  list.addEventListener('pointerdown', e => {
    const t = e.target as Element
    if (e.button || t.closest('input, button')) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    const id = t.closest<HTMLElement>('.layer')?.dataset.id
    if (!id) { select([]); return }
    pause()
    const collapse = app.selection.size > 1 && app.selection.has(id)
    if (e.shiftKey && anchor) {
      const ids = shown().map(l => l.id), a = ids.indexOf(anchor), z = ids.indexOf(id)
      select(a < 0 ? [id] : ids.slice(Math.min(a, z), Math.max(a, z) + 1))
      return
    }
    anchor = id
    if (e.metaKey || e.ctrlKey) { select([id], true); return }
    // A press on one of several may be the start of dragging them all.
    if (!app.selection.has(id)) select([id])
    drag = { id, y: e.clientY, moved: false, collapse, gap: null }
    list.setPointerCapture(e.pointerId)
  })
  list.addEventListener('pointermove', e => {
    if (!drag || find.value.trim()) return
    if (!drag.moved && Math.abs(e.clientY - drag.y) < 4) return
    drag.moved = true
    const box = list.getBoundingClientRect(), rows = [...list.querySelectorAll<HTMLElement>('.layer')]
    if (e.clientY < box.top + 24) list.scrollTop -= 10
    if (e.clientY > box.bottom - 24) list.scrollTop += 10
    const h = rows[0]!.offsetHeight
    drag.gap = Math.min(Math.max(Math.round((e.clientY - rows[0]!.getBoundingClientRect().top) / h), 0), rows.length)
    line.style.top = rows[0]!.offsetTop + drag.gap * h - 1 + 'px'
    list.append(line)
  })
  const end = (keep: boolean) => {
    const d = drag
    drag = null
    line.remove()
    if (!d || !keep) return
    if (!d.moved) { if (d.collapse) select([d.id]); return }
    const b = board()
    if (!b || d.gap === null) return
    // The list reads front to back and the board back to front.
    const all = b.layers.map(l => l.id), ids = all.filter(id => app.selection.has(id))
    const at = all.slice(0, all.length - d.gap).filter(id => !ids.includes(id)).length
    const rest = all.filter(id => !ids.includes(id))
    if ([...rest.slice(0, at), ...ids, ...rest.slice(at)].join() !== all.join()) commit(moveTo(all, ids, at))
  }
  list.addEventListener('pointerup', () => end(true))
  list.addEventListener('pointercancel', () => end(false))
  list.addEventListener('dblclick', e => {
    const r = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.layer')
    const l = board()?.layers.find(l => l.id === r?.dataset.id)
    if (!l || (e.target as Element).closest('button')) return
    key = ''
    rename(l, r!.querySelector<HTMLElement>('.name')!)
  })
  // Pointing at a layer outlines it on the canvas.
  const hover = (id: string | null) => { if (app.hover !== id) { app.hover = id; overlay() } }
  list.addEventListener('pointerover', e => hover((e.target as Element).closest<HTMLElement>('.layer')?.dataset.id ?? null))
  list.addEventListener('pointerleave', () => hover(null))

  const button = document.getElementById('panel')!
  const show = (on: boolean) => {
    document.body.classList.toggle('nolayers', !on)
    button.querySelector('.icon')!.replaceWith(icon(on ? 'left_panel_close' : 'left_panel_open'))
    button.title = button.ariaLabel = `${on ? 'Hide' : 'Show'} layers (⌘\\)`
    localStorage.setItem('layers', on ? 'on' : 'off')
  }
  toggleLayers = () => show(document.body.classList.contains('nolayers'))
  button.onclick = () => toggleLayers()
  show(localStorage.getItem('layers') !== 'off')
}
export let toggleLayers = () => {}
