import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits, describe as tell } from '../src/core/edits.ts'
import { sliced } from '../src/core/geometry.ts'
import { SLICE, newDoc, newLayer, type LayerType } from '../src/core/model.ts'

const thirds = { ...SLICE, left: 0.3, right: 0.3, top: 0.3, bottom: 0.3 }
const at = (s: typeof SLICE, w: number, h: number, unit = 1) => sliced(s, [0, 0, 100, 100], [w, h], unit)

test('the corners keep their size and the middle takes the rest', () => {
  const all = at(thirds, 400, 100)
  assert.equal(all.length, 9)
  assert.deepEqual(all[0], { from: [0, 0, 30, 30], to: [0, 0, 30, 30] })
  assert.deepEqual(all[8], { from: [70, 70, 30, 30], to: [370, 70, 30, 30] })
  assert.deepEqual(all[4], { from: [30, 30, 40, 40], to: [30, 30, 340, 40] })
})

test('corners too big for the box shrink together', () => {
  const all = at(thirds, 400, 30)
  assert.deepEqual(all[0]!.to, [0, 0, 15, 15])
  assert.equal(all.length, 6)
})

test('a tiled middle repeats, and its last piece is cut short', () => {
  const top = at({ ...thirds, center: 'tile' }, 160, 100).filter(p => p.to[1] === 0)
  assert.deepEqual(top.map(p => p.to[0]), [0, 30, 70, 110, 130])
  assert.deepEqual(top[3], { from: [30, 0, 20, 30], to: [110, 0, 20, 30] })
})

test('every sort covers its box exactly', () => {
  for (const center of ['stretch', 'tile'] as const) for (const [w, h] of [[400, 100], [33, 500], [87, 61]]) for (const cornerScale of [0.5, 1, 3]) {
    const area = at({ ...thirds, top: 0, cornerScale, center }, w!, h!).reduce((n, p) => n + p.to[2] * p.to[3], 0)
    assert.ok(Math.abs(area - w! * h!) < 0.01, `${center} ${w}x${h} at ${cornerScale}: ${area}`)
  }
})

const doc = (type: LayerType) => { const d = newDoc('t'), b = d.boards[0]!; b.layers = [{ ...newLayer(type, b), id: 'a', mediaSize: [100, 100] }]; return d }
const put = (d: ReturnType<typeof doc>, ...edits: any[]) => { const r = applyEdits(d, edits); return { ok: r.outcomes.every(o => o.ok), l: r.doc.boards[0]!.layers[0]!, doc: r.doc } }
const set = (slice: any) => ({ op: 'set', layer: 'a', props: { slice } })

test('slicing is set a part at a time, and taken off', () => {
  const a = put(doc('image'), set({ left: 0.4 }), set({ center: 'tile' }))
  assert.deepEqual(a.l.slice, { ...SLICE, left: 0.4, center: 'tile' })
  assert.ok((tell(a.doc).boards[0]!.layers[0] as any).slice)
  assert.equal(put(a.doc, set(null)).l.slice, null)
})

test('a slice that leaves no middle, or is not on a picture, is refused', () => {
  for (const bad of [{ left: 0.8 }, { top: -1 }, { center: 'spin' }, { lef: 0.1 }, 'yes']) assert.ok(!put(doc('image'), set(bad)).ok, JSON.stringify(bad))
  assert.ok(!put(doc('video'), set({})).ok)
  assert.ok(!put(doc('rectangle'), set({})).ok)
})

test('made bigger, its corners grow too', () => {
  assert.equal(put(doc('image'), set({}), { op: 'resize', layers: ['a'], by: 2 }).l.slice!.cornerScale, 2)
})
