import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits, describe } from '../src/core/edits.ts'
import { resolve, segment } from '../src/core/keyframes.ts'
import { decode, isVisible, newDoc, sourceTime } from '../src/core/model.ts'

const make = (...edits: any[]) => {
  const r = applyEdits(newDoc('t'), [{ op: 'add', type: 'rectangle', props: { name: 'r', frame: [0, 0, 100, 100] } }, ...edits])
  return { ...r, b: r.doc.boards[0]!, l: r.doc.boards[0]!.layers[0]! }
}

test('easing is eased at the quarters, not only at the middle', () => {
  assert.ok(Math.abs(segment(0.5, 'ease', 'ease') - 0.5) < 1e-6)
  assert.ok(Math.abs(segment(0.25, 'ease', 'ease') - 0.129) < 0.002)
  assert.equal(segment(0.25, 'linear', 'linear'), 0.25)
  assert.ok(segment(0.6, 'ease', 'overshoot') > 1)
  assert.equal(segment(0.99, 'hold', 'ease'), 0)
  for (const e of ['snap', 'overshoot', 'bounce', 'elastic'] as const) assert.equal(segment(1, 'ease', e), 1)
})

test('keys are sparse: each property is bracketed by the keys that carry it', () => {
  const { l } = make(
    { op: 'animate', layer: 'r', at: 0, duration: 4, from: { x: 0 }, to: { x: 400 }, easing: 'linear' },
    { op: 'keyframe', layer: 'r', time: 1, props: { opacity: 0.5 } })
  assert.equal(resolve(l, 2).center[0], 250)
  assert.equal(resolve(l, 3).opacity, 0.5)
  assert.equal(resolve(l, 9).center[0], 450)
})

test('setting a keyed property shifts its keys', () => {
  const { l } = make({ op: 'animate', layer: 'r', at: 0, duration: 1, from: { y: 0 }, to: { y: 100 } }, { op: 'set', layer: 'r', props: { y: 50 } })
  assert.equal(resolve(l, 0).center[1], 100)
  assert.equal(resolve(l, 1).center[1], 200)
})

test('a refused edit changes nothing and the batch goes on', () => {
  const { outcomes, b } = make(
    { op: 'set', layer: 'r', props: { opacity: 0.2, blend: 'nope' } },
    { op: 'add', type: 'text', props: { wat: 1 } },
    { op: 'set', layer: 'gone', props: { x: 1 } },
    { op: 'set', layer: 'r', props: { rotation: 45 } }, null)
  assert.deepEqual(outcomes.map(o => o.ok), [true, false, false, false, true, false])
  assert.equal(b.layers.length, 1)
  assert.equal(b.layers[0]!.opacity, 1)
  assert.equal(b.layers[0]!.rotation, 45)
})

test('applying edits never touches the document it was given', () => {
  const d = newDoc('t'), before = JSON.stringify(d)
  applyEdits(d, [{ op: 'board', background: '#f00' }, { op: 'add', type: 'ellipse' }])
  assert.equal(JSON.stringify(d), before)
})

test('back-to-back clips cut cleanly, and the last one holds the last frame', () => {
  const { l, b } = make({ op: 'set', layer: 'r', props: { start: 1, end: 2 } })
  assert.deepEqual([0.9, 1, 1.9, 2].map(t => isVisible(l, b, t)), [false, true, true, false])
  l.end = b.duration
  assert.ok(isVisible(l, b, b.duration))
})

test('a clip at 2x reaches its footage twice as fast, from its own start', () => {
  const { l } = make()
  Object.assign(l, { start: 1, trimStart: 3, speed: 2, mediaDuration: 10 })
  assert.equal(sourceTime(l, 2), 5)
  assert.ok(sourceTime(l, 100) < 10)
})

test('an older file opens: every missing key takes its default', () => {
  const full = make().doc
  for (const key of Object.keys(full.boards[0]!.layers[0]!)) {
    const raw = JSON.parse(JSON.stringify(full))
    if (key === 'type') continue
    delete raw.boards[0].layers[0][key]
    assert.notEqual((decode(raw).boards[0]!.layers[0] as any)[key], undefined)
  }
})

test('what describe reports can be sent back', () => {
  const { doc } = make()
  const l: any = describe(doc).boards[0]!.layers[0]
  assert.deepEqual(l.frame, [0, 0, 100, 100])
  assert.ok(applyEdits(doc, [{ op: 'set', layer: l.id, props: { frame: l.frame } }]).outcomes[0]!.ok)
})
