// What the page knows. The document on screen is the server's, plus edits sent but not yet back,
// plus the drag in progress. So an agent's change arriving mid-drag is simply drawn underneath it.

import { KEYABLE, applyEdits } from '../core/edits.ts'
import { scene, toFrame, toWorld, type Measure } from '../core/frames.ts'
import type { Box } from '../core/geometry.ts'
import { animated, quantize, resolve } from '../core/keyframes.ts'
import { FPS, ancestors, moves, tops, type Board, type Doc, type Layer, type Prop } from '../core/model.ts'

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
  const entry = { tag: crypto.randomUUID(), edits: edits.filter(e => e.leave || !['add', 'duplicate', 'split', 'freeze', 'addBoard', 'duplicateBoard', 'frame'].includes(e.op)) }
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
/** What is selected on the board being worked on. */
export const selected = (): Layer[] => board()?.layers.filter(l => app.selection.has(l.id)) ?? []
/** The board a layer is on. */
export const boardOf = (id: string): Board | undefined => [board(), ...shown?.boards ?? []].find(b => b?.layers.some(l => l.id === id))
/** What is selected on every board, this one's first. */
export const chosen = (): Layer[] => [...selected(), ...(shown?.boards ?? []).filter(b => b !== board()).flatMap(b => b.layers.filter(l => app.selection.has(l.id)))]
/** The same, without what is inside something else that is selected. */
export const chosenTops = (): Layer[] => { const ls = chosen(); return (shown?.boards ?? []).flatMap(b => tops(b, ls.filter(l => b.layers.includes(l)))) }
/** The layers like this one on every board: the same kind, by the same name. */
export const alike = (l: Layer): Layer[] => (shown?.boards ?? []).flatMap(b => b.layers.filter(x => x.type === l.type && x.name === l.name && !x.locked))

/** Where the playhead of each board not being worked on was left. */
export const playheads = new Map<string, number>()
/** A board not looked at yet shows some way in, since an animation often opens on nothing. */
export const playhead = (b: Board) => Math.min(playheads.get(b.id) ?? (moves(b) ? quantize(b.duration * 0.3) : 0), b.duration)

let measure: Measure = l => ({ width: l.size[0], height: l.size[1] })
export const measureWith = (m: Measure) => { measure = m }
let made = new WeakMap<Board, { t: number; all: Map<string, Layer> }>()
/** For when what a font measures has changed. */
export const remeasure = () => { made = new WeakMap() }
const timeOn = (b: Board) => b === board() ? app.time : playhead(b)
function all(b: Board) {
  const t = timeOn(b)
  let m = made.get(b)
  if (m?.t !== t) made.set(b, m = { t, all: scene(b, t, measure) })
  return m.all
}
/** A layer as it is at its board's playhead. */
function find(id: string): Layer | undefined {
  const here = board(), l = here && all(here).get(id)
  if (l) return l
  const b = boardOf(id)
  return b && all(b).get(id)
}
/** A layer at the playhead, in its own frame. */
export const now = (l: Layer): Layer => find(l.id) ?? resolve(l, app.time)
/** A layer at the playhead, where it is on the board. */
export const seen = (l: Layer): Layer & Box => toWorld(now(l), l.parent, find)
/** A place on the board, as a frame would have it. */
export const within = <T extends Box>(x: T, parent: string | null): T => toFrame(x, parent, find)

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
  const home = boardOf(l.id), t = home ? timeOn(home) : app.time
  if (!app.recording || !Object.keys(keys).length) return [{ op: 'set', layer: l.id, props, time: t }]
  const out: any[] = []
  if (Object.keys(rest).length) out.push({ op: 'set', layer: l.id, props: rest })
  // The first key of a property also pins what it was at the start, or there is nothing to move from.
  const had = animated(l), fresh = [...new Set(Object.keys(keys).flatMap(drives))].filter(p => !had.includes(p))
  if (fresh.length && t > l.start + 1 / FPS)
    out.push({ op: 'keyframe', layer: l.id, time: l.start, props: Object.fromEntries(fresh.map(p => [p, l[p]])) })
  out.push({ op: 'keyframe', layer: l.id, time: t, props: keys })
  return out
}
