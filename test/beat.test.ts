import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findBeat, nearestBeat, onBoard } from '../src/core/beat.ts'
import { applyEdits, describe } from '../src/core/edits.ts'
import { newDoc } from '../src/core/model.ts'
import { makeSound } from '../src/core/sounds.ts'

const heard = (wav: Uint8Array) => { const d = new Int16Array(wav.buffer, 44); return Float32Array.from({ length: d.length / 2 }, (_, i) => d[i * 2]! / 32768) }
/** How far apart two times are, as beats see it. */
const off = (t: number, first: number, bpm: number) => Math.abs(nearestBeat({ bpm, first }, t) - t)

test('the beat of music is found', () => {
  for (const [style, bpm, drop] of [['upbeat', 120, 2], ['driving', 128, 1.9], ['calm', 90, 1.3], ['upbeat', 104, 2.1]] as const) {
    const b = findBeat(heard(makeSound({ sound: 'music', style, bpm, drop }, 24).wav))
    assert.ok(b && Math.abs(b.bpm - bpm) < 0.3, `${style} ${bpm}: ${JSON.stringify(b)}`)
    assert.ok(off(drop, b.first, b.bpm) < 0.02, `${style} ${bpm}: ${JSON.stringify(b)}`)
  }
})
test('what has no beat has none found', () => {
  let seed = 1
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5
  assert.equal(findBeat(new Float32Array(48000 * 10)), null)
  assert.equal(findBeat(Float32Array.from({ length: 48000 * 10 }, noise)), null)
})
test('a trimmed clip brings its beat to where it is on the board', () => {
  const b = onBoard({ bpm: 60, first: 0.25 }, { start: 5, trimStart: 1, speed: 2 })
  assert.equal(b.bpm, 120)
  assert.ok(Math.abs(b.first - 5.125) < 1e-9)
})
test('edits count in beats', () => {
  const d = applyEdits(newDoc('t', '9:16'), [{ op: 'add', type: 'rectangle', props: { name: 'r', start: 'b1' } }, { op: 'board', beat: { bpm: 120, first: 0.1 } }, { op: 'add', type: 'rectangle', props: { name: 's', start: 'b2', end: 'b4' } }, { op: 'animate', layer: 's', at: 'b2', duration: 'b1', from: { opacity: 0 }, to: { opacity: 1 } }])
  assert.match(d.outcomes[0]!.message, /no beat yet/)
  const l = d.doc.boards[0]!.layers[0]!, near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`)
  near(l.start, 1.1); near(l.end!, 2.1); near(l.keys[0]!.time, 1.1); near(l.keys[1]!.time, 1.6)
  assert.deepEqual((describe(d.doc).boards[0] as any).beat, { bpm: 120, first: 0.1 })
  assert.equal(applyEdits(d.doc, [{ op: 'duplicateBoard', board: 0 }]).doc.boards[1]!.beat!.bpm, 120)
})
