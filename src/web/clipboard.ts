// Copy, cut and paste: layers, keyframes and boards, between boards and between files.
// It is the real clipboard, so pictures and words from other apps paste too.

import { animationEdits, keyEdits, lifted, type Clip } from '../core/clip.ts'
import { tops, type Layer } from '../core/model.ts'
import { app, arrival, board, commit, post, select, selected } from './state.ts'
import { toast, topmost } from './ui.ts'

const KIND = 'application/x-media-stitch'
/** What was copied here last, for pasting only its animation. */
let last: Clip | null = null

interface Hooks { pause(): void; remove(): void; goTo(board: string): void; bring(files: File[]): void; write(text: string): void }

/** A field being typed in has a clipboard of its own. */
const elsewhere = (e: Event) => !!topmost() || !!(e.target as Element | null)?.closest?.('input:not([type=checkbox], [type=color]), textarea, [contenteditable], .fontpanel')

function taken(): Clip | null {
  const b = board(); if (!b) return null
  const key = app.key && b.layers.find(l => l.id === app.key!.layer)?.keys.find(k => Math.abs(k.time - app.key!.time) < 0.01)
  if (key) return { kind: 'key', layer: app.key!.layer, key }
  const layers = selected()
  return layers.length ? { kind: 'layers', project: app.project, layers: lifted(b, layers, app.time) } : { kind: 'board', project: app.project, board: b }
}
const rootsOf = (ls: Layer[]) => ls.filter(l => l.parent === null)
const named = (c: Clip) => c.kind === 'key' ? 'keyframe' : c.kind === 'board' ? c.board.name : rootsOf(c.layers).length === 1 ? rootsOf(c.layers)[0]!.name : `${rootsOf(c.layers).length} layers`

export function startClipboard(h: Hooks) {
  const copy = (e: ClipboardEvent) => {
    const c = elsewhere(e) ? null : taken()
    if (!c || (e.type === 'cut' && c.kind === 'board')) return
    e.preventDefault()
    last = c
    e.clipboardData!.setData(KIND, JSON.stringify(c))
    const words = c.kind === 'layers' ? c.layers.filter(l => l.type === 'text').map(l => l.text).join('\n') : ''
    if (words) e.clipboardData!.setData('text/plain', words)
    if (e.type === 'cut') h.remove()
    toast(`${e.type === 'cut' ? 'Cut' : 'Copied'} ${named(c)}`)
  }
  document.addEventListener('copy', copy)
  document.addEventListener('cut', copy)
  document.addEventListener('paste', async e => {
    if (elsewhere(e) || !board()) return
    e.preventDefault()
    const own = e.clipboardData!.getData(KIND), files = [...e.clipboardData!.files], words = e.clipboardData!.getData('text/plain').trim()
    h.pause()
    try {
      if (own) await paste(JSON.parse(own), h)
      else if (files.length) h.bring(files)
      else if (words) h.write(words.slice(0, 2000))
    } catch (e) { toast((e as Error).message) }
  })
}

async function paste(c: Clip, h: Hooks) {
  const b = board()!
  if (c.kind === 'key') {
    const to = selected().length ? selected() : b.layers.filter(l => l.id === c.layer)
    if (!to.length) return toast('Select a layer to paste the keyframe on')
    const ids = await commit(keyEdits(c.key, to, app.time))
    return ids.length ? undefined : toast('Nothing there can be animated that way')
  }
  const r = await post('/api/paste', { to: app.project, board: b.id, clip: c })
  await arrival(r.rev)
  if (c.kind === 'board') h.goTo(r.ids[0])
  // Only what is not inside something else that was pasted.
  else select(tops(board()!, board()!.layers.filter(l => r.ids.includes(l.id))).map(l => l.id))
}

/** Give what is selected the animation of the layer that was copied. */
export async function pasteAnimation() {
  const b = board(), from = last?.kind === 'layers' && rootsOf(last.layers).length === 1 ? last.layers[0]! : null
  if (!from) return toast('Copy one animated layer first')
  if (!from.keys.length) return toast(`${from.name} isn't animated`)
  const to = selected().filter(l => l.id !== from.id)
  if (!b || !to.length) return toast('Select the layers to animate the same way')
  const edits = animationEdits(from, to, b)
  if (!edits.length) return toast('Nothing there can be animated that way')
  await commit(edits)
  toast(`Pasted the animation of ${from.name}`)
}
/** The board in front. */
export function copyBoard() {
  select([])
  document.execCommand('copy')
}
