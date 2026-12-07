import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RATE, Watcher, attacks, findings, heard, swells, loudness, made, master, onsets } from '../src/core/critique.ts'
import { TOPICS, guide, type Topic } from '../src/server/guide.ts'
import { newBoard, newLayer } from '../src/core/model.ts'

/** Left half one grey and right half another, shifted a little to move. */
const frame = (a: number, b: number, shift = 0) => {
  const px = new Uint8ClampedArray(96 * 54 * 4).fill(255)
  for (let y = 0; y < 54; y++) for (let x = 0; x < 96; x++) px.fill(x < 48 + shift ? a : b, (y * 96 + x) * 4, (y * 96 + x) * 4 + 3)
  return px
}
const watch = (n: number, f: (i: number) => Uint8ClampedArray) => { const w = new Watcher(); for (let i = 0; i < n; i++) w.add(f(i)); return w.result() }

test('a cut is found on its frame, and movement is not one', () => {
  assert.deepEqual(watch(90, i => frame(i < 45 ? 40 : 200, i < 45 ? 90 : 120, i % 9)).cuts, [45 / RATE])
  assert.deepEqual(watch(90, i => frame(40, 90, i % 9)).cuts, [])
})
test('blank frames, a cut onto one, and the end hold', () => {
  const r = watch(120, i => i >= 30 && i < 42 ? frame(255, 255) : frame(40, 120, i < 60 ? i % 9 : 0))
  assert.deepEqual(r.blank, [[1, 1.4]])
  assert.deepEqual(r.badCuts, [1])
  assert.ok(Math.abs(r.endHold - 2) < 0.1)
  assert.equal(watch(60, i => frame(40, 120, i % 9)).endHold, 0)
})
test('loudness matches the standard', () => {
  // EBU Tech 3341: a stereo 1 kHz sine peaking at -23 dBFS reads -23 LUFS.
  const tone = Float32Array.from({ length: 48000 * 5 }, (_, i) => 10 ** (-23 / 20) * Math.sin(2 * Math.PI * 1000 * i / 48000))
  const r = loudness([tone, tone])
  assert.ok(Math.abs(r.lufs + 23) < 0.1, String(r.lufs))
  assert.ok(Math.abs(r.peak + 23) < 0.1)
  assert.equal(loudness([new Float32Array(96000)]).lufs, -Infinity)
})
test('a sound is found where it starts', () => {
  const x = Float32Array.from({ length: 48000 }, (_, i) => i < 24000 ? 0 : Math.sin(i) * Math.exp(-(i - 24000) / 3000))
  const on = onsets(x)
  assert.equal(on.length, 1)
  assert.ok(Math.abs(on[0]! - 0.5) < 0.01)
})
test('every guide topic has its page', async () => {
  for (const t of Object.keys(TOPICS) as Topic[]) assert.match(await guide(t), /^# /)
})
test('a mix is brought to -14 LUFS with its peaks held', () => {
  const mix = (g: number) => [0, 1].map(() => Float32Array.from({ length: 48000 * 6 }, (_, i) => g * (Math.sin(i / 20) * 0.1 + (i % 24000 < 400 ? Math.sin(i / 3) * 0.9 : 0))))
  for (const g of [0.4, 1.5]) {
    const x = mix(g)
    master(x)
    const r = loudness(x)
    assert.ok(Math.abs(r.lufs + 14) < 0.5, String(r.lufs))
    assert.ok(r.peak <= -2.49, String(r.peak))
  }
  const quiet = mix(0.0005), was = quiet[0]!.slice()
  master(quiet)
  assert.deepEqual(quiet[0], was)
})
test('a slide between scenes is found, and busy footage is not one', () => {
  const r = watch(90, i => i < 40 || i >= 50 ? frame(30, 220, i < 40 ? -48 : 48) : frame(220, 30, (i - 40) * 9 - 45))
  assert.equal(r.moves.length, 1)
  assert.ok(Math.abs(r.moves[0]![0] - 40 / RATE) < 0.1)
  assert.deepEqual(watch(90, i => frame(30, 220, i % 2 * 10)).moves, [])
})
test('a thump under music is heard', () => {
  let seed = 1
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5
  const x = Float32Array.from({ length: 96000 }, (_, i) => noise() * 0.1 + (i < 48000 ? 0 : 0.5 * Math.sin((i - 48000) * 2 * Math.PI * 70 / 48000) * Math.exp(-(i - 48000) / 9000)))
  assert.ok(onsets(x).some(t => Math.abs(t - 1) < 0.03), onsets(x).join())
})
test('a jump cut into something moving is a cut', () => {
  // Still, then a smaller change that carries on as movement.
  const cut = watch(90, i => i < 45 ? frame(60, 90) : frame(96, 126, Math.round((i - 45) * 1.5)))
  assert.ok(cut.cuts.includes(45 / RATE), cut.cuts.join())
})
test('a video made here is judged by its own edits and sounds', () => {
  const b = newBoard('9:16', 'B'), big = newLayer('rectangle', b), small = newLayer('rectangle', b), pop = newLayer('audio', b), song = newLayer('audio', b)
  Object.assign(big, { size: [1080, 1920], start: 1.5 }); Object.assign(small, { size: [50, 50], start: 1 })
  Object.assign(pop, { name: 'pop', start: 1.5, mediaDuration: 0.2 }); Object.assign(song, { name: 'song', mediaDuration: 60 })
  b.layers = [big, small, pop, song]
  const m = made(b)
  assert.deepEqual(m.cuts, [1.5])
  const w = new Watcher()
  for (let i = 0; i < 90; i++) w.add(i < 45 ? frame(40, 90) : i < 60 ? frame(200, 120) : frame(20, 250))
  const picture = w.result(m)
  assert.deepEqual([picture.cuts, picture.inside], [[1.5], [2]])
  const said = findings({ width: 1, height: 1, duration: 3, picture, sound: null, sounds: m.sounds, hits: [{ at: 1.5, off: 0 }, { at: 2.5, off: 0.012 }] })
  assert.match(said, /hit at 1.50: a sound lands on it; "pop" starts on it/)
  assert.match(said, /hit at 2.50: a sound lands 12 ms after; no effect/)
})
test('only what changes the scene is a cut', () => {
  const b = newBoard('9:16', 'B'), put = (type: 'rectangle' | 'frame', p: object) => { const l = newLayer(type, b); Object.assign(l, { size: [1080, 1920] }, p); b.layers.push(l); return l }
  put('rectangle', { start: 1, fill: { colors: ['#000000', '#00000000'] } })
  put('rectangle', { start: 2, size: [600, 900] })
  put('rectangle', { start: 2.2, keys: [{ time: 2.2, values: { opacity: 0 }, in: 'ease', out: 'ease' }, { time: 3, values: { opacity: 1 }, in: 'ease', out: 'ease' }] })
  put('rectangle', { start: 2.5, center: [1620, 960] })
  const scene = put('frame', { start: 3 })
  put('rectangle', { parent: scene.id, start: 0 })
  assert.deepEqual(made(b).cuts, [3])
  assert.deepEqual(made(b).changes, [1, 2, 2.2, 2.5, 3])
})
test('the hardest sound near a moment is the one heard', () => {
  const all = [{ at: 1.01, rise: 5 }, { at: 1.06, rise: 20 }, { at: 3, rise: 9 }]
  assert.ok(Math.abs(heard(all, 1)! - 0.06) < 1e-9)
  assert.equal(heard(all, 2.5), 0.5)
  assert.equal(heard([], 1), null)
})
test('a swell is heard, and a cut nobody sees is still told of', () => {
  const x = Float32Array.from({ length: 96000 }, (_, i) => Math.sin(i / 8) * (0.1 + 0.4 * Math.max(0, 1 - Math.abs(i / 48000 - 1) / 0.12)))
  assert.ok(Math.abs(heard(attacks(x).filter(a => a.at === 0), 1, swells(x))! ) < 0.03)
  assert.equal(attacks(x)[0]!.at, 0)
  const w = new Watcher()
  for (let i = 0; i < 90; i++) w.add(frame(40, 90))
  assert.deepEqual(w.result({ cuts: [1.5], changes: [1.5] }).covered, [1.5])
})
