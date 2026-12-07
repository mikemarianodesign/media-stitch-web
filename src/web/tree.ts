// Frames and what is in them, as the lists show them and as drops change them.

import { childIndex, type Board, type Layer } from '../core/model.ts'
import { icon } from './icons.ts'
import { app, changed, seen, within } from './state.ts'

export interface Row { l: Layer; depth: number; folds: boolean }

/** Front first; but in a frame with a layout, in the order they are laid out. */
export function listed(b: Board): Row[] {
  const kids = childIndex(b.layers), out: Row[] = []
  const walk = (f: Layer | null, depth: number) => {
    const ks = kids.get(f?.id ?? null) ?? []
    for (const l of f?.layout ? ks : ks.toReversed()) {
      out.push({ l, depth, folds: kids.has(l.id) })
      if (!app.closed.has(l.id) && kids.has(l.id)) walk(l, depth + 1)
    }
  }
  walk(null, 0)
  return out
}
export function fold(l: Layer): HTMLElement {
  const b = document.createElement('button')
  b.className = 'fold' + (app.closed.has(l.id) ? '' : ' open')
  b.ariaLabel = `${app.closed.has(l.id) ? 'Show' : 'Hide'} what is in ${l.name}`
  b.append(icon('keyboard_arrow_right'))
  b.onclick = e => { e.stopPropagation(); app.closed.has(l.id) ? app.closed.delete(l.id) : app.closed.add(l.id); changed() }
  return b
}

/** Put layers in a frame, or out on the board, where they are. */
export function moveInto(b: Board, ls: Layer[], to: { in?: string | null; before?: string; after?: string }): any[] {
  const find = (id?: string | null) => b.layers.find(l => l.id === id)
  const parent = to.in !== undefined ? to.in : find(to.before ?? to.after)?.parent ?? null
  return [{ op: 'place', layers: ls.map(l => l.id), ...to, time: app.time },
    // Where a layout had put something is known only here.
    ...ls.filter(l => l.parent !== parent && !find(parent)?.layout).map(l => {
      const at = within(seen(l), parent)
      return { op: 'set', layer: l.id, time: app.time, props: { center: at.center, ...(find(l.parent)?.layout ? { size: at.size } : {}) } }
    })]
}
/** Dropped above, below or on a row of a list. */
export function dropOn(b: Board, ls: Layer[], target: Layer, where: 'above' | 'below' | 'inside'): any[] {
  if (where === 'inside') return moveInto(b, ls, { in: target.id })
  const flows = !!b.layers.find(l => l.id === target.parent)?.layout
  return moveInto(b, ls, (where === 'above') === flows ? { before: target.id } : { after: target.id })
}
