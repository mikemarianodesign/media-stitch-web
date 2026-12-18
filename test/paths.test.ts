import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { newDoc } from '../src/core/model.ts'

const run = (edits: any[], doc = newDoc('t', '1:1')) => applyEdits(doc, edits)

test('a watch-sized board, by preset name or size', () => {
  assert.deepEqual([newDoc('w', 'Watch').boards[0]!.width, newDoc('w', '454x454').boards[0]!.height], [454, 454])
  const { doc } = run([{ op: 'board', size: [416, 416] }])
  assert.deepEqual([doc.boards[0]!.width, doc.boards[0]!.height], [416, 416])
})

test('a ring gauge: an ellipse trimmed, with round ends and a sweep', () => {
  const { doc, outcomes } = run([
    { op: 'add', type: 'ellipse', props: { name: 'ring', stroke: { color: { colors: ['#22AA88', '#AAFFEE'], kind: 'sweep' }, width: 14, cap: 'round' }, drawTo: 0.7 } },
    { op: 'animate', layer: 'ring', at: 0, duration: 1, from: { drawTo: 0 }, to: { drawTo: 0.7 } },
  ])
  assert.ok(outcomes.every(o => o.ok), outcomes.map(o => o.message).join('\n'))
  const l = doc.boards[0]!.layers[0]!
  assert.equal(l.stroke!.cap, 'round')
  assert.equal(typeof l.stroke!.color === 'object' && l.stroke!.color.kind, 'sweep')
  assert.equal(typeof l.stroke!.color === 'object' && l.stroke!.color.angle, 0)
  assert.equal(l.keys.length, 2)
})

test('path layers take SVG path data and refuse anything else', () => {
  const { doc, outcomes } = run([
    { op: 'add', type: 'path', props: { name: 'line', path: 'M0 0 L100 50 Q 150 80 200 0' } },
    { op: 'set', layer: 'line', props: { path: '<script>' } },
    { op: 'add', type: 'rectangle', props: { path: 'M0 0 L1 1' } },
  ])
  assert.deepEqual(outcomes.map(o => o.ok), [true, false, false])
  assert.equal(doc.boards[0]!.layers[0]!.path, 'M0 0 L100 50 Q 150 80 200 0')
})

test('text follows a circle or a path, either way round, and can be moved along it', () => {
  const { doc, outcomes } = run([
    { op: 'add', type: 'text', props: { name: 'label', text: 'WEEKLY MI', path: 'circle', pathReverse: true, pathOffset: 0.5 } },
    { op: 'animate', layer: 'label', at: 0, duration: 2, from: { pathOffset: 0.4 }, to: { pathOffset: 0.6 } },
    { op: 'set', layer: 'label', props: { path: null } },
  ])
  assert.ok(outcomes.every(o => o.ok), outcomes.map(o => o.message).join('\n'))
  const l = doc.boards[0]!.layers[0]!
  assert.equal(l.path, null)
  assert.equal(l.pathReverse, true)
})

test('Material Symbols are there to be used, outlined and filled', async () => {
  const { google, isIconFont } = await import('../src/core/google.ts')
  assert.ok(isIconFont('Material Symbols Rounded Filled'))
  assert.deepEqual(google.get('Material Symbols Rounded Filled')!.icons, { family: 'Material Symbols Rounded', fill: 1 })
  assert.ok(!isIconFont('Inter'))
})

test('text bends into an arc either way, and the bend can be animated', () => {
  const { doc, outcomes } = run([
    { op: 'add', type: 'text', props: { name: 'arch', text: 'CURVED', bend: 40 } },
    { op: 'animate', layer: 'arch', at: 0, duration: 1, from: { bend: 0 }, to: { bend: -250 } },
  ])
  assert.ok(outcomes.every(o => o.ok), outcomes.map(o => o.message).join('\n'))
  assert.equal(doc.boards[0]!.layers[0]!.keys.at(-1)!.values.bend, -100)
})
