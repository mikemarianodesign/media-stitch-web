// What the page knows. The document on screen is the server's, plus edits sent but not yet back,
// plus the drag in progress. So an agent's change arriving mid-drag is simply drawn underneath it.

import { KEYABLE, applyEdits } from '../core/edits.ts'
import { scene, toFrame, toWorld, type Measure } from '../core/frames.ts'
import type { Box } from '../core/geometry.ts'
import { animated, resolve } from '../core/keyframes.ts'
import { FPS, ancestors, type Board, type Doc, type Layer, type Prop } from '../core/model.ts'

export const app = {
  project: '',
  rev: 0,
  base: null as Doc | null,
  boardID: '',
  time: 0,
  playing: false,
  recording: false,
  selection: new Set<string>(),
  /** The selected keyframe. */
  key: null as { layer: string; time: number } | null,
  /** The text layer being typed into. */
  editing: null as string | null,
  /** The picture being cropped. */
  cropping: null as string | null,
  /** The layer pointed at in the layers panel. */
  hover: null as string | null,
  /** Frames whose contents are folded away in the lists. */
  closed: new Set<string>(),
  guides: { x: null as number | null, y: null as number | null },
}

let live: any[] = []
let sent: { tag: string; edits: any[] }[] = []
let waiting: { rev: number; go: () => void }[] = []
let shown: Doc | null = null
let listen = () => {}
let say = (_: string) => {}
export function onChange(f: () => void, toast: (s: string) => void) { listen = f; say = toast }

export function changed() { listen() }
function recompute() {
  const extra = [...sent.flatMap(s => s.edits), ...live]
  shown = app.base && extra.length ? applyEdits(app.base, extra).doc : app.base
  changed()
}

export function arrived(doc: Doc | null, rev: number, tag?: string) {
  app.base = doc; app.rev = rev
  sent = sent.filter(s => s.tag !== tag)
  recompute()
  for (const w of waiting.filter(w => w.rev <= rev)) w.go()
  waiting = waiting.filter(w => w.rev > rev)
}

/** Show edits without sending them: a drag in progress. */
export function preview(edits: any[]) { live = edits; recompute() }
export function drop() { if (live.length) { live = []; recompute() } }

/** The document without the drag, so the next step of one is measured from where it began. */
export function rewind() {
  if (!live.length) return
  live = []
  const extra = sent.flatMap(s => s.edits)
  shown = app.base && extra.length ? applyEdits(app.base, extra).doc : app.base
}

/** One call is one undo step. */
export async function commit(edits: any[]): Promise<string[]> {
  live = []
  if (!edits.length) { recompute(); return [] }
  // Things that make new ids are the server's to make; everything else shows at once, and stops
  // being added here in the same moment the server's copy arrives with it.
  const entry = { tag: crypto.randomUUID(), edits: edits.filter(e => !['add', 'duplicate', 'split', 'freeze', 'addBoard', 'duplicateBoard', 'frame'].includes(e.op)) }
  sent.push(entry)
  recompute()
  try {
    const r = await post('/api/edits', { edits, project: app.project, tag: entry.tag })
    const bad = r.outcomes.filter((o: any) => !o.ok)
    if (bad.length) say(bad[0].message.replace(/^\d+: /, ''))
    await arrival(r.rev)
    return r.outcomes.flatMap((o: any) => (o.ok && o.id ? [o.id] : []))
  } catch (e) {
    say((e as Error).message)
    return []
  } finally {
    if (sent.includes(entry)) { sent = sent.filter(s => s !== entry); recompute() }
  }
}

/** When the page has caught up with a change the server has made. */
export async function arrival(rev: number) {
  if (app.rev < rev) await new Promise<void>(go => { waiting.push({ rev, go }); setTimeout(go, 2000) })
}

export async function post(path: string, body: unknown = {}): Promise<any> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json()
  if (!r.ok) throw new Error(j.error ?? r.statusText)
  return j
}

// MARK: reading

export const doc = () => shown
export const board = (): Board | undefined => shown?.boards.find(b => b.id === app.boardID) ?? shown?.boards[0]
export const selected = (): Layer[] => board()?.layers.filter(l => app.selection.has(l.id)) ?? []

let measure: Measure = l => ({ width: l.size[0], height: l.size[1] })
export const measureWith = (m: Measure) => { measure = m }
let made: { of: Board; t: number; all: Map<string, Layer> } | null = null
/** For when what a font measures has changed. */
export const remeasure = () => { made = null }
function all() {
  const b = board()
  if (!b) return new Map<string, Layer>()
  if (made?.of !== b || made.t !== app.time) made = { of: b, t: app.time, all: scene(b, app.time, measure) }
  return made.all
}
/** A layer at the playhead, in its own frame. */
export const now = (l: Layer): Layer => all().get(l.id) ?? resolve(l, app.time)
/** A layer at the playhead, where it is on the board. */
export const seen = (l: Layer): Layer => toWorld(now(l), l.parent, id => all().get(id))
/** A place on the board, as a frame would have it. */
export const within = <T extends Box>(x: T, parent: string | null): T => toFrame(x, parent, id => all().get(id))

export function select(ids: string[], add = false) {
  if (add) for (const id of ids) app.selection.has(id) ? app.selection.delete(id) : app.selection.add(id)
  else app.selection = new Set(ids)
  app.key = null
  // Something picked is something to be seen in the lists.
  const b = board()
  if (b) for (const l of selected()) for (const f of ancestors(b, l)) app.closed.delete(f.id)
  if (app.cropping && !app.selection.has(app.cropping)) app.cropping = null
  changed()
}

// MARK: writing

const drives = (k: string): Prop[] => k === 'x' || k === 'y' ? ['center'] : k === 'frame' ? ['center', 'size'] : [k as Prop]

/** A change to a layer. While Animate is on, it becomes a keyframe at the playhead. */
export function change(l: Layer, props: Record<string, any>): any[] {
  const keys = Object.fromEntries(Object.entries(props).filter(([k]) => KEYABLE.has(k)))
  const rest = Object.fromEntries(Object.entries(props).filter(([k]) => !KEYABLE.has(k)))
  if (!app.recording || !Object.keys(keys).length) return [{ op: 'set', layer: l.id, props, time: app.time }]
  const out: any[] = []
  if (Object.keys(rest).length) out.push({ op: 'set', layer: l.id, props: rest })
  // The first key of a property also pins what it was at the start, or there is nothing to move from.
  const had = animated(l), fresh = [...new Set(Object.keys(keys).flatMap(drives))].filter(p => !had.includes(p))
  if (fresh.length && app.time > l.start + 1 / FPS)
    out.push({ op: 'keyframe', layer: l.id, time: l.start, props: Object.fromEntries(fresh.map(p => [p, l[p]])) })
  out.push({ op: 'keyframe', layer: l.id, time: app.time, props: keys })
  return out
}
