import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EFFECTS, MUSIC, makeSound } from '../src/core/sounds.ts'
import { loudness, onsets } from '../src/core/critique.ts'

const heard = (wav: Uint8Array) => { const d = new Int16Array(wav.buffer, 44); return Float32Array.from({ length: d.length / 2 }, (_, i) => d[i * 2]! / 32768) }

test('every effect can be heard, and does not clip', () => {
  for (const e of Object.keys(EFFECTS)) {
    const x = heard(makeSound({ sound: e }, 5).wav), peak = Math.max(...Array.from({ length: Math.ceil(x.length / 1000) }, (_, i) => Math.max(...x.subarray(i * 1000, i * 1000 + 1000).map(Math.abs))))
    assert.ok(peak > 0.3 && peak <= 0.81, `${e} ${peak}`)
    assert.ok(Math.abs(x[0]!) < 0.02 && Math.abs(x.at(-1)!) < 0.02, `${e} clicks`)
  }
})
test('music is as long as it is asked to be, has its beat after the drop, and is the same each time', () => {
  for (const style of Object.keys(MUSIC)) {
    const a = makeSound({ sound: 'music', style, drop: 2 }, 8), x = heard(a.wav)
    assert.equal(x.length, 8 * 48000)
    assert.ok(loudness([x]).lufs > -30 && x.every(v => Number.isFinite(v)), style)
    assert.ok(onsets(x).some(t => Math.abs(t - 2) < 0.03), style)
    assert.deepEqual(makeSound({ sound: 'music', style, drop: 2 }, 8).wav, a.wav)
  }
})
test('what there is no sound for is refused', () => {
  for (const s of [{ sound: 'quack' }, { sound: 'music', style: 'polka' }, { sound: 'music', bpm: 9 }, { sound: 'music', length: 1e9 }, { sound: 'constructor' }]) assert.throws(() => makeSound(s, 5))
})
