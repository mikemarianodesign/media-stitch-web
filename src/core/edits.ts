// What an agent may do, as pure functions: JSON edits and a document in, a document and a
// line per edit out. A bad edit is refused with a reason and the rest of the batch goes on.

import { animated, quantize, resolve, setKey, valueAt } from './keyframes.ts'
import { inSeconds, type Beat } from './beat.ts'
import { reparent } from './frames.ts'
import { bounds } from './geometry.ts'
import { ADJUST, BLENDS, FILTERS, GREEN, TINTS, FPS, LAYOUT, SLICE, HALFTONE, PRESETS, boardSize, ancestors, layerEnd, subtree, tidy, tops, type Layout, newID, sourceTime, newBoard, newLayer, type Animatable, type Board, type Doc, type Easing, type Fill, type Layer, type LayerType, type Prop, type Reveal } from './model.ts'

export interface Outcome { ok: boolean; message: string; id?: string; ids?: string[] }
class Refusal extends Error {}
const refuse = (why: string): never => { throw new Refusal(why) }

/** A time as it is kept, on a frame, and as it is said. */
const secs = (t: number) => Math.round(quantize(t) * 1000) / 1000

const MAX_EDITS = 500
const EASINGS: readonly Easing[] = ['linear', 'ease', 'snap', 'overshoot', 'bounce', 'elastic', 'hold']

/** A file the server has copied in. */
export interface Imported { file: string; kind: 'image' | 'video' | 'audio'; width: number; height: number; duration: number }

/** `files`: for each import, by its place in the batch, what came in or why it could not. */
export function applyEdits(doc: Doc, edits: any[], files: (Imported | string | undefined)[] = []): { doc: Doc; outcomes: Outcome[] } {
  let current = doc
  const outcomes: Outcome[] = []
  edits.slice(0, MAX_EDITS).forEach((e, i) => {
    // Each edit works on a copy, so one that fails half way leaves nothing behind.
    const copy = structuredClone(current)
    try {
      const r = perform(copy, inSeconds(e ?? {}, () => beatOf(copy, e)), files[i])
      copy.boards.forEach(tidy)
      const before = current
      current = copy
      outcomes.push({ ok: true, message: `${i}: ${e.op} ${named(r.message, current, before)}`, id: r.id, ids: r.ids })
    } catch (err) {
      if (!(err instanceof Refusal)) throw err
      outcomes.push({ ok: false, message: `${i}: ${e?.op} refused: ${err.message}` })
    }
  })
  if (edits.length > MAX_EDITS) outcomes.push({ ok: false, message: `only the first ${MAX_EDITS} edits were applied` })
  return { doc: current, outcomes }
}

/** Ids mean nothing to whoever reads them, so each is followed by its name. */
function named(message: string, ...docs: Doc[]): string {
  return message.replace(/\b[0-9a-f]{8}\b(?! ")/g, id => {
    for (const d of docs) for (const b of d.boards) { const l = b.layers.find(l => l.id === id); if (l) return `${id} "${l.name.slice(0, 40)}"` }
    return id
  })
}

/** A layer and its animation, so many times as big, with one spot staying where it is. */
function enlarge(l: Layer, by: number, [x, y]: [number, number]) {
  const n = (v: number) => Math.round(v * by * 100) / 100, at = (v: number, o: number) => Math.round((o + (v - o) * by) * 100) / 100
  for (const v of [l, ...l.keys.map(k => k.values)]) {
    if (v.center) v.center = [at(v.center[0], x), at(v.center[1], y)]
    if (v.size) v.size = [n(v.size[0]), n(v.size[1])]
    for (const k of ['fontSize', 'cornerRadius', 'blur', 'backgroundBlur', 'perspective'] as const) if (v[k] !== undefined) v[k] = n(v[k]!)
  }
  if (l.stroke) l.stroke = { ...l.stroke, width: n(l.stroke.width), ...(l.stroke.dash ? { dash: [n(l.stroke.dash[0]), n(l.stroke.dash[1])] as [number, number] } : {}) }
  if (l.shadow) l.shadow = { ...l.shadow, x: n(l.shadow.x), y: n(l.shadow.y), blur: n(l.shadow.blur) }
  if (l.halftone) l.halftone = { ...l.halftone, size: n(l.halftone.size) }
  if (l.slice) l.slice = { ...l.slice, cornerScale: clamp(l.slice.cornerScale * by, 0.05, 8) }
  if (l.layout) l.layout = { ...l.layout, gap: n(l.layout.gap), padding: [n(l.layout.padding[0]), n(l.layout.padding[1])] }
}

function perform(doc: Doc, e: any, file?: Imported | string): { message: string; id?: string; ids?: string[] } {
  switch (e.op) {
    case 'add': {
      const b = home(doc, e)
      if (!['text', 'rectangle', 'ellipse', 'path', 'frame'].includes(e.type)) refuse('type is text, rectangle, ellipse, path or frame; for a file, op import')
      const l = newLayer(e.type as LayerType, b), f = holder(b, e.in)
      if (f) l.center = [f.size[0] / 2, f.size[1] / 2]
      // In a layout, words are as big as they are unless told otherwise.
      if (f?.layout && l.type === 'text' && !e.props?.frame && !e.props?.size) l.fit = 'width'
      setProps(l, e.props ?? {}, 0)
      if (e.type === 'text' && !e.props?.name) l.name = l.text.slice(0, 40)
      insert(b, l, e)
      return { message: `${e.type} ${l.id}`, id: l.id }
    }
    case 'import': {
      // The server has already copied the file in; only it can say what the file is.
      if (!file) refuse('files come in through import_media, or apply_edits from an agent')
      if (typeof file === 'string') return refuse(file)
      const b = home(doc, e), l = newLayer(file!.kind, b), { width, height } = file!
      l.media = file!.file
      l.mediaSize = [width, height]
      l.mediaDuration = file!.duration
      l.name = l.media.slice(9).replace(/\.[^.]+$/, '')
      const k = Math.min(b.width * 0.7 / (width || 1), b.height * 0.7 / (height || 1))
      l.size = l.type === 'audio' ? [0, 0] : [width * k, height * k]
      // In a frame a picture covers it, which is what a frame around a picture is for.
      const f = holder(b, e.in)
      if (f && l.type !== 'audio') { if (!f.layout) l.size = [...f.size]; l.center = [f.size[0] / 2, f.size[1] / 2] }
      setProps(l, e.props ?? {}, 0)
      insert(b, l, e)
      return { message: `${l.type} ${l.id} "${l.name}"${width ? ` ${width}x${height}` : ''}${file!.duration ? ` ${Math.round(file!.duration * 100) / 100}s` : ''}`, id: l.id }
    }
    case 'replace': {
      // Another file in the same place, moving the same way.
      const { l } = layer(doc, e)
      if (!file) refuse('path or media')
      if (typeof file === 'string') return refuse(file)
      if (l.type !== file!.kind) refuse(`${l.name} is ${l.type}, and that file is ${file!.kind}`)
      Object.assign(l, { media: file!.file, mediaSize: [file!.width, file!.height], mediaDuration: file!.duration, trimStart: 0, freezeAt: null, cutout: null, cutoutOn: false, crop: [0, 0, 1, 1] })
      for (const k of l.keys) delete k.values.crop
      l.keys = l.keys.filter(k => Object.keys(k.values).length)
      return { message: `${l.id} with ${file!.file.slice(9)}`, id: l.id }
    }
    case 'set': {
      const { l } = layer(doc, e)
      if (!Object.keys(e.props ?? {}).length) refuse('no props')
      setProps(l, e.props, num(e.time ?? 0, 'time'))
      return { message: l.id, id: l.id }
    }
    case 'keyframe': {
      const { b, l } = layer(doc, e)
      const t = time(e.time, 'time')
      const { a: inn } = easing(e.easing), { b: out } = easing(e.out ?? e.easing)
      const v = keyValues(l, e.props ?? {}, t)
      if (!Object.keys(v).length) refuse('no animatable props')
      const held = heldNote(b, l, v, t)
      setKey(l, t, v, { in: e.easing && inn, out: (e.out ?? e.easing) && out })
      return { message: `${l.id} at ${secs(t)}s${held}`, id: l.id }
    }
    case 'animate': {
      const { b: on, l } = layer(doc, e)
      const at = time(e.at, 'at'), end = at + Math.max(num(e.duration ?? 0.5, 'duration'), 1 / 30)
      const from = keyValues(l, e.from ?? {}, at), to = keyValues(l, e.to ?? {}, end)
      if (!Object.keys({ ...from, ...to }).length) refuse('needs from and/or to')
      // A side not given holds what the layer shows there.
      for (const p of Object.keys(to) as Prop[]) if (!(p in from)) (from as any)[p] = valueAt(l, p, at)
      for (const p of Object.keys(from) as Prop[]) if (!(p in to)) (to as any)[p] = valueAt(l, p, end)
      const { a, b } = easing(e.easing ?? 'ease'), held = heldNote(on, l, from, at)
      setKey(l, at, from, { out: b })
      setKey(l, end, to, { in: a })
      return { message: `${l.id} ${Object.keys({ ...e.from, ...e.to }).join(', ')} ${secs(at)}s to ${secs(end)}s${held}`, id: l.id }
    }
    case 'clearKeyframes': {
      const { l } = layer(doc, e)
      if (e.props) {
        for (const k of l.keys) for (const p of e.props) delete (k.values as any)[p]
        l.keys = l.keys.filter(k => Object.keys(k.values).length)
      } else l.keys = []
      return { message: l.id, id: l.id }
    }
    case 'delete': {
      const { b, l } = layer(doc, e)
      const gone = subtree(b, l)
      b.layers = b.layers.filter(x => !gone.includes(x))
      return { message: l.id }
    }
    case 'order': {
      // Among the layers beside it: a frame's contents move with it.
      const { b, l } = layer(doc, e), beside = b.layers.filter(x => x.parent === l.parent)
      const from = beside.indexOf(l)
      const to = ({ front: beside.length - 1, back: 0, forward: from + 1, backward: from - 1 } as any)[e.to] ?? e.index
      if (!Number.isInteger(to)) refuse('to is front, back, forward or backward')
      beside.splice(from, 1)
      beside.splice(Math.max(to, 0), 0, l)
      b.layers = [...b.layers.filter(x => x.parent !== l.parent), ...beside]
      tidy(b)
      return { message: `${l.id} ${e.to ?? e.index}`, id: l.id }
    }
    case 'place': {
      // Into a frame, out of one, or to a place among the layers of another: nothing moves on the board.
      const found = list(e.layers ?? [e.layer]).map(ref => layer(doc, { layer: ref, board: e.board })), b = found[0]?.b ?? refuse('no layers')
      const ls = tops(b, b.layers.filter(x => found.some(f => f.l === x))), by = e.before ?? e.after
      const beside = by === undefined ? null : findLayer(b, by) ?? refuse(`no layer ${by}`)
      if (!beside && e.in === undefined) refuse('in (a frame, or null for the board), before or after')
      const parent = beside ? beside.parent : holder(b, e.in)?.id ?? null
      for (const l of ls) {
        if (l === beside) refuse('it cannot be beside itself')
        if (subtree(b, l).some(x => x.id === parent)) refuse('a frame cannot go inside itself')
      }
      for (const l of ls) reparent(b, l, parent, num(e.time ?? 0, 'time'))
      const rest = b.layers.filter(x => !ls.includes(x)), at = beside ? rest.indexOf(beside) + (e.after !== undefined ? 1 : 0) : rest.length
      b.layers = [...rest.slice(0, at), ...ls, ...rest.slice(at)]
      tidy(b)
      return { message: ls.map(l => l.id).join(', '), id: ls[0]?.id }
    }
    case 'resize': {
      // Everything about them, in proportion: their words, their contents, and the paths they move along.
      const found = list(e.layers ?? [e.layer]).map(ref => layer(doc, { layer: ref, board: e.board })), b = found[0]?.b ?? refuse('no layers')
      const ls = tops(b, b.layers.filter(x => found.some(f => f.l === x) && x.type !== 'audio')), by = num(e.by, 'by')
      if (!ls.length) refuse('nothing that has a size')
      if (found.some(f => f.b !== b)) refuse('those are on different boards; resize them a board at a time')
      if (!(by >= 0.01 && by <= 100)) refuse('by is how many times as big, from 0.01 to 100')
      // `around` is the spot that stays still, measured as the layers' own places are.
      if (ls.some(l => l.parent !== ls[0]!.parent)) refuse('those are in different frames; resize them a frame at a time')
      const t = num(e.time ?? 0, 'time'), r = bounds(ls.map(l => resolve(l, t)))
      const spot = nums(e.around ?? [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], 2, 'around') as [number, number]
      for (const l of ls) for (const x of subtree(b, l)) enlarge(x, by, x === l ? spot : [0, 0])
      return { message: `${ls.map(l => l.id).join(', ')} by ${Math.round(by * 1000) / 1000}`, id: ls[0]!.id, ids: ls.map(l => l.id) }
    }
    case 'toBoard': {
      // To another board, on top. `by` is how far apart the two boards measure the same spot.
      const found = list(e.layers ?? [e.layer]).map(ref => layer(doc, { layer: ref, board: e.board })), b = found[0]?.b ?? refuse('no layers'), to = board(doc, e.to ?? refuse('to: a board'))
      if (to === b) refuse('it is on that board already')
      const ls = tops(b, b.layers.filter(x => found.some(f => f.l === x))), [dx, dy] = nums(e.by ?? [0, 0], 2, 'by') as [number, number]
      const t = num(e.time ?? 0, 'time'), all = ls.flatMap(l => subtree(b, l))
      for (const l of ls) { reparent(b, l, null, t); slide(l, dx, dy) }
      b.layers = b.layers.filter(x => !all.includes(x))
      inTime(all, to)
      to.layers.push(...all)
      return { message: `${ls.map(l => l.id).join(', ')} on ${to.name}`, id: ls[0]!.id, ids: ls.map(l => l.id) }
    }
    case 'frame': {
      // Put a frame around some layers.
      const found = list(e.layers).map(ref => layer(doc, { layer: ref, board: e.board })), b = found[0]?.b ?? refuse('no layers')
      const t = num(e.time ?? 0, 'time'), ls = tops(b, b.layers.filter(x => found.some(f => f.l === x) && x.type !== 'audio'))
      if (!ls.length) refuse('nothing that can be in a frame')
      const parent = ls.every(l => l.parent === ls[0]!.parent) ? ls[0]!.parent : null
      const f = newLayer('frame', b), r = bounds(ls.map(l => {
        const copy = structuredClone(l)
        reparent({ ...b, layers: b.layers.map(x => x === l ? copy : x) }, copy, parent, t)
        return resolve(copy, t)
      }))
      f.name = 'Group'
      f.clip = false
      f.parent = parent
      f.size = [Math.max(r.x1 - r.x0, 1), Math.max(r.y1 - r.y0, 1)]
      f.center = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2]
      setProps(f, e.props ?? {}, 0)
      b.layers.splice(b.layers.indexOf(ls.at(-1)!), 0, f)
      for (const l of ls) reparent(b, l, f.id, t)
      tidy(b)
      return { message: `${f.id} around ${ls.map(l => l.id).join(', ')}`, id: f.id }
    }
    case 'unframe': {
      // Take a frame away and leave what was in it.
      const { b, l } = layer(doc, e)
      if (l.type !== 'frame') refuse('that is not a frame')
      const ls = b.layers.filter(x => x.parent === l.id)
      for (const x of ls) reparent(b, x, l.parent, num(e.time ?? 0, 'time'))
      const rest = b.layers.filter(x => !ls.includes(x))
      rest.splice(rest.indexOf(l), 1, ...ls)
      b.layers = rest
      tidy(b)
      return { message: ls.map(x => x.id).join(', '), ids: ls.map(x => x.id) }
    }
    case 'duplicate': {
      const { b, l } = layer(doc, e)
      const all = copies(subtree(b, l)), copy = all[0]!
      if (e.leave) {
        // The copy stays in its place, underneath, and the first is the one carried off.
        copy.name = l.name
        l.name = `${l.name} copy`
        b.layers.splice(b.layers.indexOf(l), 0, ...all)
        return { message: copy.id, id: copy.id }
      }
      if (e.to !== undefined) {
        const to = board(doc, e.to)
        if (to !== b) { reparent(b, copy, null, 0); paste(to, all); return { message: `${copy.id} on ${to.name}`, id: copy.id } }
      }
      if (e.props) {
        // Where it is told to be, or where the first is.
        copy.name = `${l.name} copy`
        setProps(copy, e.props, 0)
        b.layers.splice(b.layers.indexOf(l) + subtree(b, l).length, 0, ...all)
        return { message: copy.id, id: copy.id }
      }
      copy.name = `${l.name} copy`
      const [x, y] = l.center
      copy.center = [x + 40, y + 40]
      for (const k of copy.keys) if (k.values.center) k.values.center = [k.values.center[0] + 40, k.values.center[1] + 40]
      b.layers.splice(b.layers.indexOf(l) + all.length, 0, ...all)
      return { message: copy.id, id: copy.id }
    }
    case 'split': {
      const { b, l } = layer(doc, e)
      const tail = split(b, l, quantize(time(e.time, 'time')))
      return { message: `${l.id} into ${l.id} and ${tail.id}`, id: tail.id }
    }
    case 'freeze': {
      // Stop on a frame, then carry on: what is left of the clip waits until the hold is over.
      const { b, l } = layer(doc, e)
      if (l.type !== 'video') refuse('only a video can freeze')
      const t = quantize(time(e.time, 'time')), hold = Math.max(quantize(num(e.duration ?? 1, 'duration')), 1 / FPS)
      const still = structuredClone(l)
      still.freezeAt = sourceTime(l, t)
      const tail = split(b, l, t)
      for (const p of animated(l)) (still as any)[p] = valueAt(still, p, t)
      Object.assign(still, { id: newID(), name: `${l.name} freeze`, start: t, end: quantize(t + hold), keys: [], muted: true })
      b.layers.splice(b.layers.indexOf(l) + 1, 0, still)
      const end = layerEnd(tail, b)
      tail.start = quantize(tail.start + hold)
      if (tail.end !== null) tail.end = quantize(tail.end + hold)
      for (const k of tail.keys) k.time = quantize(k.time + hold)
      if (tail.start >= b.duration - 1e-6 || end <= t) b.layers = b.layers.filter(x => x !== tail)
      return { message: `${l.id} held ${hold}s as ${still.id}`, id: still.id }
    }
    case 'shift': {
      // The whole thing happens earlier or later: its keys go with it.
      const { b, l } = layer(doc, e)
      const all = subtree(b, l), clip = (x: Layer) => x.type === 'video' || x.type === 'audio', wanted = num(e.by, 'by')
      // What is simply there from the beginning does not hold the rest back: it goes on being there from the beginning.
      const first = Math.min(...all.flatMap(x => [...x.keys.map(k => k.time), ...(x.start > 0 || (x === l && clip(x)) ? [x.start] : x.end === null ? [] : [x.end - 1 / FPS])]))
      const by = quantize(clamp(wanted, Number.isFinite(first) ? -Math.max(first, 0) : 0, Math.max(b.duration - 1 / FPS - l.start, 0)))
      if (!by && quantize(wanted)) refuse(wanted < 0 ? 'it, or something in it, already begins at 0' : 'it already begins at the end of the board')
      for (const x of all) {
        // A clip already playing at 0 has been playing for longer.
        if (clip(x) && x.start + by < 0) x.trimStart += -(x.start + by) * x.speed
        x.start = quantize(Math.max(x.start + by, 0))
        if (x.end !== null) x.end = quantize(x.end + by)
        for (const k of x.keys) k.time = quantize(k.time + by)
      }
      return { message: `${l.id} by ${secs(by)}s${by === quantize(wanted) ? '' : ', as far as it goes'}`, id: l.id }
    }
    case 'moveKey': {
      const { l } = layer(doc, e)
      const k = keyAt(l, e.time), to = quantize(time(e.to, 'to'))
      if (to !== k.time) {
        l.keys = l.keys.filter(x => x !== k)
        // Dropped on another key, they become one.
        setKey(l, to, k.values, { in: k.in, out: k.out })
      }
      return { message: `${l.id} to ${to}s`, id: l.id }
    }
    case 'deleteKey': {
      const { l } = layer(doc, e)
      const k = keyAt(l, e.time)
      if (e.prop !== undefined) delete (k.values as any)[e.prop]
      if (e.prop === undefined || !Object.keys(k.values).length) l.keys = l.keys.filter(x => x !== k)
      return { message: l.id, id: l.id }
    }
    case 'easeKey': {
      const { l } = layer(doc, e)
      const k = keyAt(l, e.time)
      if (e.in !== undefined) k.in = easing(e.in).a
      if (e.out !== undefined) k.out = easing(e.out).b
      return { message: l.id, id: l.id }
    }
    case 'board': {
      const b = board(doc, e.board)
      if (e.name !== undefined) b.name = str(e.name, 'name')
      if (e.duration !== undefined) b.duration = quantize(clamp(num(e.duration, 'duration'), 0.1, 600))
      if (e.background !== undefined) b.background = fill(e.background)
      if (e.beat !== undefined) b.beat = beat(e.beat)
      if (e.index !== undefined) {
        const to = clamp(Math.round(num(e.index, 'index')), 0, doc.boards.length - 1)
        doc.boards = doc.boards.filter(x => x !== b)
        doc.boards.splice(to, 0, b)
      }
      if (e.preset !== undefined) [b.width, b.height] = preset(e.preset)
      if (e.size !== undefined) [b.width, b.height] = nums(e.size, 2, 'size').map(n => Math.round(clamp(n, 16, 4096))) as [number, number]
      return { message: b.name }
    }
    case 'addBoard': {
      const p = e.preset ?? '9:16'
      preset(p)
      const b = newBoard(p, e.name ?? `Board ${doc.boards.length + 1}`)
      doc.boards.push(b)
      return { message: `${b.name} ${b.id}`, id: b.id }
    }
    case 'paste': {
      const b = board(doc, e.board), ls = reviveAll(e.layers, b)
      if (!ls.length) refuse('nothing to paste')
      paste(b, ls)
      return { message: ls.map(l => l.id).join(', '), ids: ls.map(l => l.id) }
    }
    case 'pasteBoard': case 'duplicateBoard': {
      const from = e.op === 'duplicateBoard' ? board(doc, e.board) : e.data ?? {}, b = newBoard()
      b.width = Math.round(clamp(num(from.width, 'width'), 16, 4096))
      b.height = Math.round(clamp(num(from.height, 'height'), 16, 4096))
      b.duration = quantize(clamp(num(from.duration, 'duration'), 0.1, 600))
      b.background = fill(from.background)
      b.beat = beat(from.beat ?? null)
      b.layers = reviveAll(from.layers, b)
      const name = str(e.name ?? from.name, 'name'), used = new Set(doc.boards.map(b => b.name)), stem = name.replace(/ \d+$/, '')
      b.name = name
      for (let n = 2; used.has(b.name); n++) b.name = `${stem} ${n}`
      const after = e.op === 'duplicateBoard' ? from : e.board === undefined ? doc.boards.at(-1) : board(doc, e.board)
      doc.boards.splice(doc.boards.indexOf(after) + 1, 0, b)
      return { message: `${b.name} ${b.id}`, id: b.id, ids: [b.id] }
    }
    case 'deleteBoard': {
      if (doc.boards.length < 2) refuse('a file keeps at least one board')
      const b = board(doc, e.board)
      doc.boards = doc.boards.filter(x => x !== b)
      return { message: b.name }
    }
  }
  return refuse('unknown op; one of add, import, replace, set, keyframe, animate, clearKeyframes, moveKey, deleteKey, easeKey, split, freeze, shift, duplicate, delete, order, place, resize, toBoard, frame, unframe, board, addBoard, duplicateBoard, deleteBoard')
}

/** `under` a layer, `to: "back"`, or on top. */
export function insert(b: Board, l: Layer, e: any) {
  let i = e.to === 'back' ? 0 : b.layers.length
  const under = e.under ? findLayer(b, e.under) ?? refuse(`no layer ${e.under}`) : null
  l.parent = holder(b, e.in)?.id ?? under?.parent ?? null
  if (under) i = b.layers.indexOf(under)
  b.layers.splice(i, 0, l)
}

const list = (v: any): any[] => Array.isArray(v) && v.length <= 1000 ? v : refuse('layers: a list')

/** A layer off the clipboard, which anything may have written: every value is checked as an edit's would be. */
function revive(raw: any, b: Board): Layer {
  const type = oneOf(raw?.type, ['text', 'rectangle', 'ellipse', 'path', 'image', 'video', 'audio', 'frame'] as const, 'type')
  const l = newLayer(type, b), { id, type: _, parent, keys, media, mediaDuration, mediaSize, cutout, ...props } = raw
  if (type === 'image' || type === 'video' || type === 'audio') {
    if (typeof media !== 'string' || !isMediaName(media)) refuse('media: a file name')
    l.media = media
    l.mediaDuration = num(mediaDuration, 'mediaDuration')
    l.mediaSize = nums(mediaSize, 2, 'mediaSize') as [number, number]
  }
  if (type === 'image' && typeof cutout === 'string') l.cutout = isMediaName(cutout) ? cutout : refuse('cutout: a file name')
  setProps(l, props, 0)
  for (const k of list(keys ?? [])) setKey(l, time(k?.time, 'time'), keyValues(l, k.values ?? {}, 0), { in: oneOf(k.in, EASINGS, 'in'), out: oneOf(k.out, EASINGS, 'out') })
  return l
}
export const isMediaName = (s: string) => /^[^/\\\0]+$/.test(s) && !s.startsWith('.')

/** On top, where they were; or beside, if that would hide them exactly behind what they are copies of. */
function paste(b: Board, ls: Layer[]) {
  const roots = ls.filter(l => !ls.some(x => x.id === l.parent))
  const move = (dx: number, dy: number) => {
    for (const l of roots) slide(l, dx, dy)
  }
  const seen = roots.filter(l => l.type !== 'audio'), at = (l: Layer) => valueAt(l, 'center', l.start)
  const on = ([x, y]: [number, number]) => x >= 0 && x <= b.width && y >= 0 && y <= b.height
  if (seen.length) {
    // A bigger board's corner may be nowhere on this one.
    const xs = seen.map(l => at(l)[0]), ys = seen.map(l => at(l)[1]), mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2
    if (!seen.some(l => on(l.center) || l.keys.some(k => k.values.center && on(k.values.center)))) move(b.width / 2 - mid(xs), b.height / 2 - mid(ys))
    const same = (a: Layer, x: Layer) => a.type === x.type && a.name === x.name && a.start === x.start && Math.hypot(at(a)[0] - at(x)[0], at(a)[1] - at(x)[1]) < 1
    for (let n = 0; n < 20 && seen.every(l => b.layers.some(x => same(x, l))); n++) move(40, 40)
  }
  inTime(ls, b)
  b.layers.push(...ls)
}
/** A layer and its whole path. */
function slide(l: Layer, dx: number, dy: number) {
  l.center = [l.center[0] + dx, l.center[1] + dy]
  for (const k of l.keys) if (k.values.center) k.values.center = [k.values.center[0] + dx, k.values.center[1] + dy]
}
/** Something that begins after a shorter board is over would never be seen. */
function inTime(ls: Layer[], b: Board) {
  for (const l of ls) if (l.start >= b.duration - 1 / FPS) {
    for (const k of l.keys) k.time = Math.max(quantize(k.time - l.start), 0)
    if (l.end !== null) l.end = quantize(l.end - l.start)
    l.start = 0
  }
}

/** A layer named as a frame. */
export function holder(b: Board, ref: any): Layer | null {
  if (ref === undefined || ref === null) return null
  const f = findLayer(b, ref) ?? refuse(`no layer ${ref}`)
  return f.type === 'frame' ? f : refuse(`${ref} is not a frame`)
}
/** New ids, with everything still inside what it was inside. */
function copies(ls: Layer[]): Layer[] {
  const ids = new Map(ls.map(l => [l.id, newID()]))
  return ls.map(l => ({ ...structuredClone(l), id: ids.get(l.id)!, parent: l.parent === null ? null : ids.get(l.parent) ?? l.parent }))
}
function reviveAll(raw: any, b: Board): Layer[] {
  const from = list(raw), ls = from.map(l => revive(l, b)), ids = new Map(from.map((l, i) => [l.id, ls[i]!.id]))
  ls.forEach((l, i) => { l.parent = ids.get(from[i].parent) ?? null })
  return ls
}
/** Two whole layers: each can be trimmed back over the cut. The first keeps its id. */
function split(b: Board, l: Layer, t: number): Layer {
  const end = layerEnd(l, b)
  if (t < l.start + 1 / FPS - 1e-6 || t > end - 1 / FPS + 1e-6) refuse(`${t}s is not inside ${l.name}, which runs ${l.start}s to ${end}s`)
  const tail = structuredClone(l)
  tail.id = newID()
  tail.start = t
  if (l.freezeAt === null && (l.type === 'video' || l.type === 'audio')) tail.trimStart = l.trimStart + (t - l.start) * l.speed
  for (const p of animated(l)) {
    const at = valueAt(l, p, t), times = l.keys.filter(k => k.values[p] !== undefined).map(k => k.time)
    // A move that crosses the cut is kept whole on both sides, so each half follows the same curve:
    // the first keeps the key it was heading for, the second the key it came from.
    const next = times.find(x => x > t + 1e-6) ?? t, last = times.findLast(x => x < t - 1e-6) ?? t
    const crosses = next > t && last < t
    for (const k of l.keys) if (k.time > (crosses ? next : t) + 1e-6) delete k.values[p]
    for (const k of tail.keys) if (k.time < (crosses ? last : t) - 1e-6) delete k.values[p]
    for (const half of [l, tail]) if (!half.keys.some(k => k.values[p] !== undefined)) (half as any)[p] = at
  }
  for (const half of [l, tail]) half.keys = half.keys.filter(k => Object.keys(k.values).length)
  l.end = t
  // A frame's contents show only while it does, so each half can have all of them.
  const inside = copies(subtree(b, l).slice(1)).map(x => ({ ...x, parent: x.parent === l.id ? tail.id : x.parent }))
  b.layers.splice(b.layers.indexOf(l) + subtree(b, l).length, 0, tail, ...inside)
  return tail
}

// MARK: finding things

export function board(doc: Doc, ref: any): Board {
  if (ref === undefined || ref === null) return doc.boards[0]!
  const b = typeof ref === 'number' ? doc.boards[ref] : doc.boards.find(b => b.id === ref || b.name === ref)
  return b ?? refuse(`no board ${ref}`)
}
/** Where something new goes: the board it names, or that of the layer it goes in or under. */
function home(doc: Doc, e: any): Board {
  const by = e.in ?? e.under
  return e.board === undefined && typeof by === 'string' ? doc.boards.find(b => findLayer(b, by)) ?? board(doc, undefined) : board(doc, e.board)
}
function findLayer(b: Board, ref: any): Layer | undefined {
  const byID = b.layers.find(l => l.id === ref)
  if (byID) return byID
  const named = b.layers.filter(l => l.name === ref)
  if (named.length > 1) refuse(`${named.length} layers are called "${ref}": ${named.map(l => `${l.id}${l.parent ? ` in "${b.layers.find(f => f.id === l.parent)?.name}"` : ''}`).join(', ')}. Use an id, or "frame/name"`)
  if (named.length || typeof ref !== 'string' || !ref.includes('/')) return named[0]
  // "Card 2/Picture": the Picture somewhere in Card 2.
  const i = ref.lastIndexOf('/'), frame = findLayer(b, ref.slice(0, i))
  return frame && findLayer({ ...b, layers: subtree(b, frame).slice(1) }, ref.slice(i + 1))
}
export function layer(doc: Doc, e: any): { b: Board; l: Layer } {
  for (const b of e.board === undefined ? doc.boards : [board(doc, e.board)]) {
    const l = findLayer(b, e.layer ?? e.id)
    if (l) return { b, l }
  }
  return refuse(`no layer ${e.layer ?? e.id}`)
}

function keyAt(l: Layer, t: any) {
  return l.keys.find(k => Math.abs(k.time - num(t, 'time')) < 0.01) ?? refuse(`${l.id} has no key at ${t}s`)
}

// MARK: reading values

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi)
function num(v: any, what: string): number { return typeof v === 'number' && Number.isFinite(v) ? v : refuse(`${what}: a number`) }
function time(v: any, what: string): number { const t = num(v, what); return t >= 0 ? t : refuse(`${what}: seconds from 0`) }
function str(v: any, what: string): string { return typeof v === 'string' ? v : refuse(`${what}: a string`) }
function bool(v: any, what: string): boolean { return typeof v === 'boolean' ? v : refuse(`${what}: true or false`) }
function nums(v: any, n: number, what: string): number[] {
  return Array.isArray(v) && v.length === n && v.every(x => Number.isFinite(x)) ? v : refuse(`${what}: ${n} numbers`)
}
function oneOf<T extends string>(v: any, all: readonly T[], what: string): T { return all.includes(v) ? v : refuse(`${what}: one of ${all.join(', ')}`) }
export function color(v: any, what = 'colour'): string {
  return typeof v === 'string' && /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ? '#' + v.replace('#', '') : refuse(`${what}: a hex colour`)
}
function fill(v: any): Fill {
  if (typeof v === 'string') return color(v)
  if (!Array.isArray(v?.colors) || v.colors.length < 2) return refuse('fill: a hex colour or {colors: [two or more], angle, kind}')
  const g: Fill = { colors: v.colors.map((c: any) => color(c)), angle: v.angle === undefined ? 90 : num(v.angle, 'angle') }
  if (v.kind !== undefined) g.kind = oneOf<'linear' | 'radial' | 'sweep'>(v.kind, ['linear', 'radial', 'sweep'], 'kind')
  if (g.kind === 'sweep' && v.angle === undefined) g.angle = 0
  if (v.stops !== undefined) g.stops = nums(v.stops, g.colors.length, 'stops')
  return g
}
function layout(v: any): Layout {
  for (const k of Object.keys(v)) if (!(k in LAYOUT)) refuse(`layout has no ${k}; it has ${Object.keys(LAYOUT).join(', ')}`)
  const side = typeof v.padding === 'number' ? [v.padding, v.padding] : nums(v.padding, 2, 'padding [sides, top and bottom]')
  const ends = ['start', 'center', 'end'] as const
  return {
    flow: oneOf(v.flow, ['row', 'column'], 'flow'), gap: num(v.gap, 'gap'), padding: side.map(n => Math.max(n, 0)) as [number, number],
    align: oneOf(v.align, ends, 'align'), justify: oneOf(v.justify, [...ends, 'between'], 'justify'), hug: oneOf(v.hug, ['both', 'width', 'height', 'none'], 'hug'),
  }
}
function beat(v: any): Beat | null {
  if (v === null) return null
  const bpm = clamp(num(v.bpm, 'bpm'), 20, 400), gap = 60 / bpm, first = num(v.first ?? 0, 'first')
  return { bpm, first: first < 0 ? first + Math.ceil(-first / gap) * gap : first }
}
/** A time, which may be in beats, as seconds. */
export function seconds(b: Board, t: number | string): number {
  const at = time(inSeconds({ time: t }, () => b.beat ?? refuse(`${b.name} has no beat yet: use find_beat`)).time, 'time')
  return typeof t === 'string' ? secs(at) : at
}
/** The beat of the board an edit is about. */
function beatOf(doc: Doc, e: any): Beat {
  const ref = e.layer ?? e.id, b = ref !== undefined && e.op !== 'board' ? layer(doc, e).b : board(doc, e.board)
  return b.beat ?? refuse(`"b" counts beats, and ${b.name} has no beat yet: use find_beat, or op board with beat {bpm, first}`)
}
function preset(v: any): [number, number] { return boardSize(String(v)) ?? refuse(`preset: one of ${Object.keys(PRESETS).join(', ')}, or a size such as "454x454"`) }

/** One word for a whole move. `a` is how it arrives, `b` how it leaves. */
function easing(v: any): { a: Easing; b: Easing } {
  if (v === undefined) return { a: 'ease', b: 'ease' }
  if (v === 'easeIn') return { a: 'linear', b: 'ease' }
  if (v === 'easeOut') return { a: 'ease', b: 'linear' }
  const e = oneOf(v, ['linear', 'ease', 'snap', 'overshoot', 'bounce', 'elastic', 'hold'] as const, 'easing (or easeIn, easeOut)')
  return { a: e, b: e === 'hold' || e === 'linear' ? e : 'ease' }
}

/** Before its first key a property holds that key's value, which is not always what was meant. */
function heldNote(b: Board, l: Layer, values: Partial<Animatable>, t: number): string {
  // Nor does it matter before anything can be seen of it.
  const seen = Math.max(l.start, ...ancestors(b, l).map(f => f.start))
  if (quantize(t) <= seen + 1e-6) return ''
  const has = new Set(animated(l))
  const odd = (Object.keys(values) as Prop[]).filter(p => !has.has(p) && JSON.stringify(round(values[p])) !== JSON.stringify(round(l[p])))
  return odd.length ? `. Note: from ${secs(seen)}s until then it now has this ${odd.join(', ')} too, not what it was set to` : ''
}

// MARK: properties

/** Animatable properties, in the same words `set` takes. x, y and frame become center and size. */
function keyValues(l: Layer, props: any, t: number): Partial<Animatable> {
  if (props.cropPixels !== undefined) props = inFractions(l, props)
  const now = resolve(l, t)
  const out: any = {}
  let center = now.center, size = now.size, moved = false, sized = false
  for (const [k, v] of Object.entries<any>(props)) {
    switch (k) {
      case 'frame': { const [x, y, w, h] = nums(v, 4, k) as [number, number, number, number]; size = [w, h]; center = [x + w / 2, y + h / 2]; moved = sized = true; break }
      case 'center': center = nums(v, 2, k) as any; moved = true; break
      case 'x': center = [num(v, k) + size[0] / 2, center[1]]; moved = true; break
      case 'y': center = [center[0], num(v, k) + size[1] / 2]; moved = true; break
      case 'size': size = nums(v, 2, k) as any; sized = true; break
      case 'volume': out[k] = clamp(num(v, k), 0, 10); break
      case 'opacity': case 'reveal': case 'tintAmount': out[k] = clamp(num(v, k), 0, 1); break
      case 'scale': out[k] = clamp(num(v, k), 0, 20); break
      case 'blur': case 'backgroundBlur': case 'cornerRadius': out[k] = Math.max(num(v, k), 0); break
      case 'fontSize': out[k] = clamp(num(v, k), 4, 800); break
      case 'crop': {
        if (v === null) { out[k] = [0, 0, 1, 1]; break }
        const [x, y, w, h] = nums(v, 4, k) as [number, number, number, number]
        if (x < -0.001 || y < -0.001 || w < 0.01 || h < 0.01 || x + w > 1.001 || y + h > 1.001) refuse('crop: [x, y, width, height] as fractions inside the picture')
        out[k] = [x, y, w, h]
        break
      }
      case 'exposure': case 'contrast': case 'saturation': case 'warmth': out[k] = clamp(num(v, k), -1, 1); break
      case 'perspective': out[k] = clamp(num(v, k), 100, 100_000); break
      case 'drawFrom': case 'drawTo': case 'pathOffset': out[k] = clamp(num(v, k), -10, 10); break
      case 'bend': out[k] = clamp(num(v, k), -100, 100); break
      case 'rotation': case 'rotateX': case 'rotateY': case 'hue': out[k] = num(v, k); break
      case 'fill': out[k] = fill(v); break
      case 'textColor': out[k] = color(v); break
      default: refuse(`${k} cannot be keyframed`)
    }
  }
  if (moved) out.center = center
  if (sized) out.size = [Math.max(size[0], 1), Math.max(size[1], 1)]
  return out
}

export const KEYABLE = new Set(['frame', 'center', 'x', 'y', 'size', 'opacity', 'volume', 'reveal', 'scale', 'blur', 'backgroundBlur', 'cornerRadius', 'fontSize', 'rotation', 'rotateX', 'rotateY', 'perspective', 'fill', 'textColor', 'crop', 'tintAmount', 'drawFrom', 'drawTo', 'pathOffset', 'bend', ...ADJUST])

/** A crop in the picture's own pixels, as it is kept. */
function inFractions(l: Layer, { cropPixels: v, ...props }: any) {
  if (v === null) return { ...props, crop: null }
  const [w, h] = l.mediaSize ?? [0, 0], p = nums(v, 4, 'cropPixels')
  if (!w || !h) refuse('cropPixels is for pictures and videos')
  if (p[0]! < 0 || p[1]! < 0 || p[2]! <= 0 || p[3]! <= 0 || p[0]! + p[2]! > w + 1 || p[1]! + p[3]! > h + 1) refuse(`cropPixels: [x, y, width, height] inside its ${w}x${h}`)
  return { ...props, crop: [p[0]! / w, p[1]! / h, p[2]! / w, p[3]! / h] }
}

export function setProps(l: Layer, props: any, t: number) {
  if (props.cropPixels !== undefined) props = inFractions(l, props)
  if (props.filter !== undefined) {
    const { filter, ...rest } = props
    props = { ...FILTERS[oneOf(filter, Object.keys(FILTERS), 'filter')], ...rest }
  }
  const keyable = Object.fromEntries(Object.entries(props).filter(([k]) => KEYABLE.has(k)))
  const values: any = keyValues(l, keyable, t)
  const keyed = new Set(animated(l))
  const shown: any = resolve(l, t)
  for (const p of Object.keys(values) as Prop[]) {
    if (!keyed.has(p)) { (l as any)[p] = values[p]; continue }
    // A property with keys is SHIFTED: every key moves by the change, so the edit shows.
    const was = shown[p], now = values[p]
    const shift = typeof now === 'number' ? (v: number) => v + now - was
      : Array.isArray(now) ? (v: number[]) => v.map((n, i) => n + now[i] - was[i])
      : () => now
    for (const k of l.keys) if (k.values[p] !== undefined) (k.values as any)[p] = shift(k.values[p] as any)
  }
  for (const [k, v] of Object.entries<any>(props)) {
    if (KEYABLE.has(k)) continue
    switch (k) {
      case 'name': case 'text': case 'font': l[k] = str(v, k); break
      case 'tabular': l.tabular = bool(v, k); if (l.tabular && l.type !== 'text') refuse('tabular is for text'); break
      case 'hidden': case 'locked': case 'muted': case 'clip': case 'mask': case 'cutoutOn': case 'fillWidth': case 'fillHeight': l[k] = bool(v, k); break
      case 'weight': l.weight = clamp(num(v, k), 100, 900); break
      case 'lineHeight': case 'letterSpacing': l[k] = num(v, k); break
      case 'align': l.align = oneOf(v, ['left', 'center', 'right'], k); break
      case 'blend': l.blend = oneOf(v, BLENDS, k); break
      case 'greenScreen': case 'tint': {
        if (v !== null && l.type !== 'image' && l.type !== 'video') refuse(`${k} is for pictures and videos`)
        if (v !== null && typeof v !== 'object') refuse(`${k}: {color, ...} or null`)
        if (k === 'tint') l.tint = v === null ? null : { color: color(v.color ?? l.tint?.color ?? '#2A9D8F'), mode: oneOf(v.mode ?? l.tint?.mode ?? 'color', TINTS, 'mode') }
        else if (v === null) l.greenScreen = null
        else {
          const g = { ...GREEN, ...l.greenScreen, ...v }
          l.greenScreen = { color: color(g.color), reach: clamp(num(g.reach, 'reach'), 0, 1), soft: clamp(num(g.soft, 'soft'), 0, 1), spill: clamp(num(g.spill, 'spill'), 0, 1) }
        }
        break
      }
      case 'slice': {
        if (v === null) { l.slice = null; break }
        if (l.type !== 'image') refuse('slice is for pictures')
        if (typeof v !== 'object') refuse('slice: {left, top, right, bottom, cornerScale, center} or null')
        const odd = Object.keys(v).find(p => !(p in SLICE))
        if (odd) refuse(`slice has no ${odd}; it takes ${Object.keys(SLICE).join(', ')}`)
        const c = { ...SLICE, ...l.slice, ...v }
        for (const p of ['left', 'top', 'right', 'bottom'] as const) if (!(num(c[p], p) >= 0 && c[p] <= 1)) refuse(`${p}: a fraction of the picture, from 0 to 1`)
        if (c.left + c.right > 0.998 || c.top + c.bottom > 0.998) refuse('slice: left and right, and top and bottom, must leave some of the middle')
        l.slice = { left: c.left, top: c.top, right: c.right, bottom: c.bottom, cornerScale: clamp(num(c.cornerScale, 'cornerScale'), 0.05, 8), center: oneOf(c.center, ['stretch', 'tile'], 'center') }
        break
      }
      case 'sizing': l.sizing = oneOf(v, ['fill', 'fit'], k); break
      case 'fit': l.fit = oneOf(v, ['box', 'width', 'height'], k); break
      case 'layout': l.layout = v === null ? null : l.type === 'frame' ? layout({ ...LAYOUT, ...l.layout, ...v }) : refuse('layout is for frames'); break
      case 'revealStyle': l.revealStyle = v === null ? null : oneOf<Reveal>(v, ['fade', 'rise', 'blur', 'pop', 'typewriter'], k); break
      case 'revealUnit': l.revealUnit = oneOf(v, ['character', 'word', 'line'], k); break
      case 'anchor': l.anchor = nums(v, 2, k) as any; break
      case 'start': l.start = quantize(time(v, k)); break
      case 'end': l.end = v === null ? null : quantize(time(v, k)); break
      case 'trimStart': l.trimStart = time(v, k); break
      case 'freezeAt': l.freezeAt = v === null ? null : time(v, k); break
      case 'sync': break
      case 'speed': l.speed = clamp(num(v, k), 0.1, 10); break
      case 'stroke': {
        if (v === null) { l.stroke = null; break }
        if (typeof v !== 'object') refuse('stroke: {color, width, cap} or null')
        const c = { ...l.stroke, ...v }
        l.stroke = { color: fill(c.color ?? '#000000'), width: num(c.width ?? 4, 'stroke width') }
        if (c.cap !== undefined && c.cap !== 'butt') l.stroke.cap = oneOf<'butt' | 'round' | 'square'>(c.cap, ['butt', 'round', 'square'], 'cap')
        if (c.dash !== undefined && c.dash !== null) {
          const [on, off] = nums(c.dash, 2, 'dash')
          if (!(on! > 0 && off! >= 0)) refuse('dash: [on, off] in points, on more than 0')
          l.stroke.dash = [on!, off!]
        }
        break
      }
      case 'path': {
        if (v === null && l.type !== 'path') { l.path = null; break }
        if (l.type !== 'path' && l.type !== 'text') refuse('path is for path layers, and for text to follow')
        const d = str(v, k).trim()
        if (d !== 'circle' && !/^[Mm]/.test(d)) refuse(`path: SVG path data starting with M${l.type === 'text' ? ", or 'circle'" : ''}`)
        if (d !== 'circle' && !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/.test(d)) refuse('path: only SVG path commands and numbers')
        l.path = d
        break
      }
      case 'pathReverse': l.pathReverse = bool(v, k); break
      case 'halftone': {
        if (v === null) { l.halftone = null; break }
        if (l.type === 'audio') refuse('halftone is for what can be seen')
        if (typeof v !== 'object') refuse('halftone: {size, angle, fade, shape} or null')
        const odd = Object.keys(v).find(p => !(p in HALFTONE))
        if (odd) refuse(`halftone has no ${odd}; it takes size, angle, fade and shape`)
        const c = { ...HALFTONE, ...l.halftone, ...v }
        l.halftone = { size: clamp(num(c.size, 'size'), 2, 200), angle: num(c.angle, 'angle'), fade: clamp(num(c.fade, 'fade'), 0, 1) }
        if (c.shape !== undefined && c.shape !== 'circle') l.halftone.shape = oneOf<'circle' | 'square'>(c.shape, ['circle', 'square'], 'shape')
        break
      }
      case 'textFill': {
        if (v === null) { l.textFill = null; break }
        if (l.type !== 'text') refuse('textFill is for text')
        const g = fill(v)
        if (typeof g === 'string') { l.textColor = g; l.textFill = null } else l.textFill = g
        break
      }
      case 'shadow': l.shadow = v === null ? null : { color: color(v.color ?? '#00000080'), x: num(v.x ?? 0, 'x'), y: num(v.y ?? 8, 'y'), blur: num(v.blur ?? 24, 'blur') }; break
      default: refuse(`unknown property ${k}`)
    }
  }
  if (props.sync !== undefined) {
    if (l.type !== 'video' && l.type !== 'audio') refuse('sync is for videos and sounds')
    const [from, at] = nums(props.sync, 2, 'sync') as [number, number]
    if (from < 0 || from > l.mediaDuration) refuse(`sync: it has only ${Math.round(l.mediaDuration * 100) / 100} s`)
    const board = quantize(at)
    const trim = from - (board - l.start) * l.speed
    if (trim < -0.008) refuse(`sync: to reach ${from} s by ${secs(board)} s, start it at ${secs(Math.ceil((board - from / l.speed) * FPS) / FPS)} s or later`)
    l.trimStart = Math.max(trim, 0)
  }
  if (l.end !== null && l.end <= l.start) refuse('end must come after start')
}

// MARK: describing

const round = (v: any): any => typeof v === 'number' ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(round) : v

/** The document in the words the edits take, leaving out whatever is at its default. */
export function describe(doc: Doc) {
  return {
    file: doc.name,
    boards: doc.boards.map(b => ({
      id: b.id, name: b.name, size: [b.width, b.height], duration: b.duration, background: b.background, ...(b.beat ? { beat: { bpm: round(b.beat.bpm), first: round(b.beat.first) } } : {}),
      layers: b.layers.map(l => {
        const base: any = newLayer(l.type, b)
        const { id, type, name, parent, center: [cx, cy], size: [w, h], keys, ...rest } = l
        const out: any = { id, type, name }
        const f = ancestors(b, l)[0]
        if (f) out.in = f.id
        // A layout decides where its contents go.
        if (f?.layout) out.size = round([w, h])
        else if (type !== 'audio') out.frame = round([cx - w / 2, cy - h / 2, w, h])
        for (const [k, v] of Object.entries(rest))
          if (JSON.stringify(v) !== JSON.stringify(base[k])) out[k] = round(v)
        if (keys.length) out.keyframes = keys.map(k => ({ time: round(k.time), ...Object.fromEntries(Object.entries(k.values).map(([p, v]) => [p, round(v)])), in: k.in, out: k.out }))
        return out
      }),
    })),
  }
}
