import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { newDoc } from '../src/core/model.ts'

const start = () => applyEdits(newDoc('t', '1:1'), [
  { op: 'add', type: 'rectangle', props: { name: 'a', frame: [100, 100, 200, 100], stroke: { color: '#000000', width: 4 } } },
  { op: 'add', type: 'frame', props: { name: 'f', frame: [500, 300, 100, 100], cornerRadius: 10 } },
  { op: 'add', type: 'text', in: 'f', props: { name: 'w', frame: [10, 20, 80, 40], fontSize: 30 } },
  { op: 'animate', layer: 'a', at: 0, duration: 1, from: { center: [0, 150] }, to: { center: [200, 150] } },
]).doc
const named = (d: ReturnType<typeof start>, n: string) => d.boards[0]!.layers.find(l => l.name === n)!

test('several layers grow together, with what is in them and how they move', () => {
  const r = applyEdits(start(), [{ op: 'resize', layers: ['a', 'f'], by: 2, around: [100, 100] }])
  assert.ok(r.outcomes[0]!.ok, r.outcomes[0]!.message)
  const a = named(r.doc, 'a'), f = named(r.doc, 'f'), w = named(r.doc, 'w')
  assert.deepEqual([a.center, a.size, a.stroke!.width], [[300, 200], [400, 200], 8])
  assert.deepEqual(a.keys.map(k => k.values.center), [[-100, 200], [300, 200]])
  assert.deepEqual([f.center, f.size, f.cornerRadius], [[1000, 600], [200, 200], 20])
  // Inside the frame, from the frame's own corner, and once.
  assert.deepEqual([w.center, w.size, w.fontSize], [[100, 80], [160, 80], 60])
})
test('a frame and something in it are one thing', () => {
  assert.equal(named(applyEdits(start(), [{ op: 'resize', layers: ['f', 'w'], by: 2 }]).doc, 'w').fontSize, 60)
})
test('with no spot given, the middle stays', () => {
  assert.deepEqual(named(applyEdits(start(), [{ op: 'resize', layer: 'f', by: 0.5 }]).doc, 'f').center, [550, 350])
})
test('what makes no sense is refused', () => {
  for (const e of [{ by: 0 }, { by: -1 }, { by: 'x' }, {}, { by: 2, layers: ['a', 'w'] }, { by: 2, layers: [] }]) assert.equal(applyEdits(start(), [{ op: 'resize', layers: ['a'], ...e }]).outcomes[0]!.ok, false, JSON.stringify(e))
})
