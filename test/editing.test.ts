import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { handlePoint, hits, resize, snap, toBoard, toLocal, type Handle } from '../src/core/geometry.ts'
import { newDoc } from '../src/core/model.ts'

const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-6, `${a} is not ${b}`))
const box = { center: [500, 400] as [number, number], size: [200, 100] as [number, number], anchor: [0.2, 0.9] as [number, number], rotation: 30, scale: 1.5 }

test('board and layer coordinates undo each other', () => {
  near(toLocal(box, toBoard(box, [37, -12])), [37, -12])
  assert.ok(hits(box, toBoard(box, [99, 49])))
  assert.ok(!hits(box, toBoard(box, [101, 0])))
})

test('a resize leaves the opposite side where it is, however the layer is turned', () => {
  for (const h of [[1, 1], [-1, -1], [1, 0], [0, -1]] as Handle[]) {
    const o: Handle = [-h[0] as any, -h[1] as any]
    const r = { ...box, ...resize(box, h, toBoard(box, [h[0] * 160, h[1] * 90]), false, false) }
    near(handlePoint(r, o), handlePoint(box, o))
    if (h[0]) assert.ok(Math.abs(r.size[0] - 260) < 1e-6)
    else assert.equal(r.size[0], 200)
  }
})

test('resizing from the middle and in proportion', () => {
  const r = { ...box, ...resize(box, [1, 1], toBoard(box, [200, 60]), true, true) }
  near(r.size, [400, 200])
  near(toBoard(r, [0, 0]), toBoard(box, [0, 0]))
})

test('a layer cannot be turned inside out', () => {
  const r = resize(box, [1, 1], toBoard(box, [-900, -900]), false, false)
  near(r.size, [4, 4])
})

test('snapping takes the nearest line in reach', () => {
  assert.deepEqual(snap([10, 50], [0, 53, 100], 6), { by: 3, at: 53 })
  assert.deepEqual(snap([10], [30], 6), { by: 0, at: null })
})

const start = () => applyEdits(newDoc('t'), [
  { op: 'add', type: 'rectangle', props: { name: 'r', start: 1, end: 2 } },
  { op: 'animate', layer: 'r', at: 1, duration: 1, from: { opacity: 0 }, to: { opacity: 1 } }]).doc
const run = (...e: any[]) => { const r = applyEdits(start(), e); return { ...r, ls: r.doc.boards[0]!.layers, l: r.doc.boards[0]!.layers[0]! } }

test('shifting a layer carries its keys and stops at zero', () => {
  const { l } = run({ op: 'shift', layer: 'r', by: -5 })
  assert.deepEqual([l.start, l.end, ...l.keys.map(k => k.time)], [0, 1, 0, 1])
})

test('keys move, merge, ease and go', () => {
  assert.deepEqual(run({ op: 'moveKey', layer: 'r', time: 2, to: 1.5 }).l.keys.map(k => k.time), [1, 1.5])
  const merged = run({ op: 'moveKey', layer: 'r', time: 1, to: 2 }).l.keys
  assert.deepEqual([merged.length, merged[0]!.values.opacity], [1, 0])
  assert.equal(run({ op: 'easeKey', layer: 'r', time: 2, in: 'bounce' }).l.keys[1]!.in, 'bounce')
  assert.equal(run({ op: 'deleteKey', layer: 'r', time: 1, prop: 'opacity' }).l.keys.length, 1)
  assert.ok(!run({ op: 'deleteKey', layer: 'r', time: 4 }).outcomes[0]!.ok)
})

test('a duplicate is its own layer, above the original', () => {
  const { ls } = run({ op: 'duplicate', layer: 'r' })
  assert.equal(ls.length, 2)
  assert.notEqual(ls[0]!.id, ls[1]!.id)
  ls[1]!.keys[0]!.values.opacity = 0.7
  assert.equal(ls[0]!.keys[0]!.values.opacity, 0)
})
