import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { newDoc } from '../src/core/model.ts'

const two = (...edits: any[]) => { const r = applyEdits(newDoc('t', '1:1'), [{ op: 'addBoard', name: 'B', preset: '9:16' }, ...edits]); for (const o of r.outcomes) assert.ok(o.ok, o.message); return r.doc }

test('a layer goes to another board with its contents and its path', () => {
  const d = two({ op: 'add', type: 'frame', props: { name: 'f', frame: [900, 100, 200, 200] } }, { op: 'add', type: 'rectangle', in: 'f', props: { name: 'r', frame: [10, 10, 50, 50] } },
    { op: 'animate', layer: 'f', at: 0, duration: 1, from: { center: [1000, 200] }, to: { center: [1300, 200] } })
  const id = d.boards[0]!.layers[0]!.id
  const r = applyEdits(d, [{ op: 'toBoard', layers: ['f'], to: 'B', by: [-1200, 0] }]), [a, b] = r.doc.boards
  assert.equal(a!.layers.length, 0)
  assert.deepEqual(b!.layers.map(l => l.name), ['f', 'r'])
  assert.equal(b!.layers[0]!.id, id)
  assert.equal(b!.layers[1]!.parent, id)
  assert.deepEqual(b!.layers[0]!.keys.map(k => k.values.center), [[-200, 200], [100, 200]])
  assert.deepEqual(b!.layers[1]!.center, [35, 35])
})
test('out of a frame, it lands where it was drawn', () => {
  const d = two({ op: 'add', type: 'frame', props: { name: 'f', frame: [100, 100, 200, 200] } }, { op: 'add', type: 'rectangle', in: 'f', props: { name: 'r', frame: [10, 10, 50, 50] } })
  const [a, b] = applyEdits(d, [{ op: 'toBoard', layers: ['r'], to: 'B', by: [5, 0] }]).doc.boards
  assert.deepEqual(a!.layers.map(l => l.name), ['f'])
  assert.deepEqual([b!.layers[0]!.center, b!.layers[0]!.parent], [[140, 135], null])
})
test('nowhere to go is refused', () => {
  const d = two({ op: 'add', type: 'rectangle', props: { name: 'r' } })
  for (const e of [{ to: 0 }, { to: 'nope' }, {}, { to: 'B', by: 3 }, { to: 'B', layers: ['x'] }]) assert.equal(applyEdits(d, [{ op: 'toBoard', layers: ['r'], ...e }]).outcomes[0]!.ok, false)
})
test('boards change places', () => {
  assert.deepEqual(applyEdits(two(), [{ op: 'board', board: 'B', index: 0 }]).doc.boards.map(b => b.name)[0], 'B')
})

test('something put in a frame goes to the board the frame is on', () => {
  const r = applyEdits(newDoc('t', '9:16'), [{ op: 'addBoard', name: 'Two' }, { op: 'add', type: 'frame', board: 'Two', props: { name: 'f' } }, { op: 'add', type: 'text', in: 'f' }])
  assert.equal(r.doc.boards[1]!.layers.length, 2)
})
