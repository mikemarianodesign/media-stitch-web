import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accents, findBeat, nearestBeat, onBoard } from '../src/core/beat.ts'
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
test('bars are told by how hard the beats land', () => {
  const x = Float32Array.from({ length: 48000 * 16 }, (_, i) => { const t = i / 48000 - 0.1, n = Math.floor(t * 2), s = t * 2 - n; return t < 0 ? 0 : Math.sin(i * 0.4) * Math.exp(-s * 12) * (n % 4 === 2 ? 0.9 : 0.4) })
  const b = findBeat(x)!, a = accents(x, b), bar = a.bar!
  assert.ok(Math.abs(b.bpm - 120) < 0.2)
  assert.ok(off(1.1, b.first + bar * 0.5, 30) < 0.02, JSON.stringify([b, bar]))
})
test('a copy can be changed as it is made, and its parts found', () => {
  const pic = { file: '12345678-dog.png', kind: 'image' as const, width: 10, height: 10, duration: 0 }
  const r = applyEdits(newDoc('t', '9:16'), [{ op: 'add', type: 'frame', props: { name: 'Card' } }, { op: 'add', type: 'text', in: 'Card', props: { name: 'Title', text: 'Cat' } }, { op: 'import', in: 'Card', path: 'x', props: { name: 'Art' } },
    { op: 'duplicate', layer: 'Card', props: { name: 'Card 2', x: 10 } }, { op: 'set', layer: 'Card 2/Title', props: { text: 'Dog' } }, { op: 'replace', layer: 'Card 2/Art', path: 'y' }, { op: 'set', layer: 'Title', props: { text: '?' } }],
    [undefined, undefined, { ...pic, file: '12345678-cat.png' }, undefined, undefined, pic])
  assert.deepEqual(r.outcomes.map(o => o.ok), [true, true, true, true, true, true, false], r.outcomes.map(o => o.message).join())
  assert.deepEqual(r.doc.boards[0]!.layers.map(l => l.type === 'text' ? l.text : l.media ?? l.name), ['Card', 'Cat', '12345678-cat.png', 'Card 2', 'Dog', '12345678-dog.png'])
  assert.match(r.outcomes[6]!.message, /[0-9a-f]{8}( "Title")? in "Card"/)
})
