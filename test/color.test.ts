import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyEdits, describe } from '../src/core/edits.ts'
import { resolve } from '../src/core/keyframes.ts'
import { FILTERS, decode, newDoc, newLayer } from '../src/core/model.ts'
import { colorUniforms, recoloured } from '../src/render/color.ts'

const doc = () => { const d = newDoc('t', '1:1'), l = newLayer('image', d.boards[0]!); l.name = 'p'; l.media = 'x.png'; d.boards[0]!.layers.push(l); return d }
const set = (props: any, d = doc()) => { const r = applyEdits(d, [{ op: 'set', layer: 'p', props }]); return { ok: r.outcomes[0]!.ok, doc: r.doc, l: r.doc.boards[0]!.layers[0]! } }

test('a picture is left alone until something is asked of it', () => {
  assert.equal(recoloured(doc().boards[0]!.layers[0]!), false)
  assert.equal(describe(doc()).boards[0]!.layers[0].greenScreen, undefined)
  assert.equal(recoloured(set({ tint: { color: '#f00' }, tintAmount: 0 }).l), false)
  assert.equal(colorUniforms(set({ greenScreen: {} }).l).length, 20)
})
test('a filter is where the dials are', () => {
  const { l, doc: d } = set({ filter: 'noir' })
  for (const [k, v] of Object.entries(FILTERS.noir!)) assert.equal((l as any)[k], v)
  assert.equal(recoloured(set({ filter: 'none' }, d).l), false)
  assert.equal(set({ filter: 'noir', contrast: 0.5 }).l.contrast, 0.5)
})
test('part of a green screen or tint can be changed on its own', () => {
  const a = set({ greenScreen: { color: '#112233', reach: 0.4 } }), b = set({ greenScreen: { soft: 2 } }, a.doc)
  assert.deepEqual(b.l.greenScreen, { color: '#112233', reach: 0.4, soft: 1, spill: 0.7 })
  assert.equal(set({ greenScreen: null }, b.doc).l.greenScreen, null)
  assert.deepEqual(set({ tint: { mode: 'flat' } }, set({ tint: { color: '#fff' } }).doc).l.tint, { color: '#fff', mode: 'flat' })
})
test('nonsense is refused, and so is a green screen on words', () => {
  for (const p of [{ filter: 'toString' }, { tint: { mode: 'x' } }, { greenScreen: { color: 'green' } }, { greenScreen: 3 }, { exposure: 'a' }]) assert.equal(set(p).ok, false, JSON.stringify(p))
  const r = applyEdits(newDoc('t'), [{ op: 'add', type: 'text', props: { name: 'w' } }, { op: 'set', layer: 'w', props: { greenScreen: {} } }])
  assert.equal(r.outcomes[1]!.ok, false)
})
test('the dials animate, and files from before them open', () => {
  const r = applyEdits(doc(), [{ op: 'animate', layer: 'p', at: 0, duration: 1, from: { exposure: -1 }, to: { exposure: 1 }, easing: 'linear' }])
  assert.ok(Math.abs(resolve(r.doc.boards[0]!.layers[0]!, 0.5).exposure) < 1e-9)
  const raw = JSON.parse(JSON.stringify(doc()))
  for (const k of ['exposure', 'contrast', 'saturation', 'warmth', 'hue', 'tint', 'tintAmount', 'greenScreen']) delete raw.boards[0].layers[0][k]
  assert.equal(recoloured(decode(raw).boards[0]!.layers[0]!), false)
})
