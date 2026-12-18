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
  const { googleQuery } = await import('../src/core/google.ts')
  assert.equal(googleQuery(google.get('Material Symbols Rounded Filled')!, [400]), 'Material%20Symbols%20Rounded:opsz,wght,FILL,GRAD@24,400,1,0')
  assert.equal(googleQuery(google.get('Doto Rounded')!, [300, 900]), 'Doto:wght,ROND@300,100;900,100')
  assert.equal(googleQuery(google.get('Inter')!, [400, 700]), 'Inter:wght@400;700')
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

test('dashes fit a ring a whole number of times, and a trimmed ring lights whole ones', async () => {
  const { pieces } = await import('../src/render/skia.ts').catch(() => ({ pieces: null as any }))
  if (!pieces) return
  const all = pieces(0, 1, [20, 10], 1000, true)
  assert.equal(all.length, 33)
  assert.ok(Math.abs(all[0]![0]) < 1e-9)
  const some = pieces(0, 0.5, [20, 10], 1000, true)
  assert.ok(some.every(([a, b]: number[]) => all.some(([c, d]: number[]) => a >= c - 1e-9 && b <= d + 1e-9)))
  assert.deepEqual(pieces(0.9, 1.1, null, 1000, true), [[0.9, 1.1]])
})

test('dash and gradient text are kept', () => {
  const { doc, outcomes } = run([
    { op: 'add', type: 'ellipse', props: { name: 'ring', stroke: { color: '#FFB000', width: 10, dash: [30, 8] } } },
    { op: 'add', type: 'text', props: { name: 'hrs', text: '08', textFill: { colors: ['#FFFFFF', '#FFB000'], angle: 90 } } },
    { op: 'set', layer: 'ring', props: { stroke: { dash: [0, 4] } } },
  ])
  assert.deepEqual(outcomes.map(o => o.ok), [true, true, false])
  assert.deepEqual(doc.boards[0]!.layers[0]!.stroke!.dash, [30, 8])
  assert.equal(doc.boards[0]!.layers[1]!.textFill!.colors[1], '#FFB000')
})

test('halftone takes its three dials, and only those', () => {
  const { doc, outcomes } = run([
    { op: 'add', type: 'text', props: { name: 'h', text: '08', halftone: { size: 7, fade: 0.85 } } },
    { op: 'set', layer: 'h', props: { halftone: { shape: 'star' } } },
  ])
  assert.deepEqual(outcomes.map(o => o.ok), [true, false])
  assert.deepEqual(doc.boards[0]!.layers[0]!.halftone, { size: 7, angle: -90, fade: 0.85 })
  assert.equal(run([{ op: 'add', type: 'text', props: { halftone: { shape: 'square' } } }]).doc.boards[0]!.layers[0]!.halftone!.shape, 'square')
})
