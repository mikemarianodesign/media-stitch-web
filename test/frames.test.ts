import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lifted } from '../src/core/clip.ts'
import { applyEdits, describe } from '../src/core/edits.ts'
import { scene, toWorld, type Measure } from '../src/core/frames.ts'
import { toBoard } from '../src/core/geometry.ts'
import { decode, isVisible, newDoc, type Board, type Doc } from '../src/core/model.ts'

// Ten wide a letter and twenty tall a line.
const measure: Measure = (l, w) => { const n = l.text.length * 10; return w === null ? { width: n, height: 20 } : { width: Math.min(n, w), height: 20 * Math.ceil(n / w) } }
const doc = (...edits: any[]) => { const r = applyEdits(newDoc('t', '1:1'), edits); for (const o of r.outcomes) assert.ok(o.ok, o.message); return r.doc }
const at = (d: Doc, name: string, t = 0) => {
  const b = d.boards[0]!, all = scene(b, t, measure), l = b.layers.find(l => l.name === name)!
  return toWorld(all.get(l.id)!, l.parent, id => all.get(id))
}
const names = (b: Board) => b.layers.map(l => l.name).join(' ')
const box = (name: string, frame: number[], more: any = {}) => ({ op: 'add', type: 'rectangle', ...more, props: { name, frame, ...more.props } })
const frame = (name: string, frame: number[], props: any = {}, more: any = {}) => ({ op: 'add', type: 'frame', ...more, props: { name, frame, ...props } })
const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 0.01, `${a} is not ${b}`))

test('what is in a frame moves, turns and scales with it', () => {
  const d = doc(frame('f', [100, 100, 200, 200]), box('a', [0, 0, 100, 100], { in: 'f' }))
  near(at(d, 'a').center, [150, 150])
  const turned = applyEdits(d, [{ op: 'set', layer: 'f', props: { rotation: 90, scale: 2, x: 400 } }]).doc, a = at(turned, 'a')
  near(a.center, [600, 100])
  near([a.rotation, a.scale], [90, 2])
  const keyed = applyEdits(d, [{ op: 'animate', layer: 'f', at: 0, duration: 1, from: { x: 0 }, to: { x: 500 }, easing: 'linear' }]).doc
  near(at(keyed, 'a', 1).center, [550, 150])
})
test('going into and out of frames, however turned, leaves a layer where it is', () => {
  for (const anchor of [[0.5, 0.5], [0, 1]]) {
    const d = doc(frame('f', [100, 100, 200, 300], { rotation: 30, scale: 1.5 }), frame('g', [20, 30, 100, 80], { rotation: -70, scale: 0.5 }, { in: 'f' }), box('a', [700, 600, 90, 60], { props: { rotation: 10, anchor } }))
    const corner = (d: Doc) => toBoard(at(d, 'a'), [45, 30]), was = corner(d)
    const inside = applyEdits(d, [{ op: 'place', layers: ['a'], in: 'g' }]).doc
    assert.equal(inside.boards[0]!.layers.at(-1)!.parent, inside.boards[0]!.layers[1]!.id)
    near(corner(inside), was)
    const out = applyEdits(inside, [{ op: 'place', layers: ['a'], in: null }]).doc
    near(corner(out), was)
    near([out.boards[0]!.layers.at(-1)!.rotation, out.boards[0]!.layers.at(-1)!.scale], [10, 1])
  }
})
test('a group goes around its layers, and comes apart, and nothing moves', () => {
  const d = doc(box('a', [100, 100, 50, 50]), box('b', [300, 200, 50, 50]), box('c', [0, 0, 10, 10]), { op: 'animate', layer: 'a', at: 0, duration: 1, from: { x: 0 }, to: { x: 100 } })
  const g = applyEdits(d, [{ op: 'frame', layers: ['a', 'b'], time: 1 }]).doc, b = g.boards[0]!
  assert.equal(names(b), 'Group a b c')
  near(at(g, 'Group').center, [225, 175])
  for (const t of [0, 1]) for (const n of ['a', 'b']) near(at(g, n, t).center, at(d, n, t).center)
  const u = applyEdits(g, [{ op: 'unframe', layer: 'Group' }]).doc
  assert.equal(names(u.boards[0]!), 'a b c')
  for (const t of [0, 1]) for (const n of ['a', 'b']) near(at(u, n, t).center, at(d, n, t).center)
})
test('order is among the layers beside, and contents stay with their frame', () => {
  const d = doc(frame('f', [0, 0, 100, 100]), box('a', [0, 0, 9, 9], { in: 'f' }), box('b', [0, 0, 9, 9], { in: 'f' }), box('c', [0, 0, 9, 9]))
  const order = (layer: string, to: string) => names(applyEdits(d, [{ op: 'order', layer, to }]).doc.boards[0]!)
  assert.equal(order('f', 'forward'), 'c f a b')
  assert.equal(order('a', 'front'), 'f b a c')
  assert.equal(order('c', 'back'), 'c f a b')
  assert.equal(names(applyEdits(d, [{ op: 'place', layers: ['c'], before: 'b' }]).doc.boards[0]!), 'f a c b')
  assert.equal(names(applyEdits(d, [{ op: 'place', layers: ['a', 'b'], after: 'c' }]).doc.boards[0]!), 'f c a b')
})
test('a frame cannot go inside itself, and a broken file is mended', () => {
  const d = doc(frame('f', [0, 0, 100, 100]), frame('g', [0, 0, 50, 50], {}, { in: 'f' }), box('a', [0, 0, 9, 9]))
  for (const e of [{ layers: ['f'], in: 'g' }, { layers: ['f'], in: 'f' }, { layers: ['f'], before: 'g' }, { layers: ['a'], in: 'nothing' }, { layers: ['f'], in: 'a' }])
    assert.equal(applyEdits(d, [{ op: 'place', ...e }]).outcomes[0]!.ok, false, JSON.stringify(e))
  const raw = JSON.parse(JSON.stringify(d)), [f, g, a] = raw.boards[0].layers
  f.parent = g.id; a.parent = 'gone'
  const ok = decode(raw).boards[0]!
  assert.equal(ok.layers.length, 3)
  assert.ok(ok.layers.some(l => l.parent === null))
  // A file from before frames.
  for (const l of raw.boards[0].layers) for (const k of ['parent', 'clip', 'mask', 'layout', 'fit', 'fillWidth', 'fillHeight']) delete l[k]
  assert.ok(decode(raw).boards[0]!.layers.every(l => l.parent === null && l.fit === 'box'))
})
test('copying, deleting, cutting in two and moving in time take everything inside along', () => {
  const d = doc(frame('f', [100, 100, 100, 100]), frame('g', [10, 10, 50, 50], {}, { in: 'f' }), box('a', [5, 5, 9, 9], { in: 'g', props: { start: 1 } }))
  const kids = (b: Board, f: string) => b.layers.filter(l => l.parent === f).length
  const dup = applyEdits(d, [{ op: 'duplicate', layer: 'f' }]).doc.boards[0]!
  assert.equal(new Set(dup.layers.map(l => l.id)).size, 6)
  for (const f of dup.layers.filter(l => l.type === 'frame')) assert.equal(kids(dup, f.id), 1)
  assert.equal(applyEdits(d, [{ op: 'delete', layer: 'f' }]).doc.boards[0]!.layers.length, 0)
  const cut = applyEdits(d, [{ op: 'split', layer: 'f', time: 2 }]).doc.boards[0]!
  assert.equal(cut.layers.length, 6)
  for (const f of cut.layers.filter(l => l.type === 'frame')) assert.equal(kids(cut, f.id), 1)
  assert.deepEqual(cut.layers.filter(l => l.name === 'a').map(l => [isVisible(l, cut, 1.5), isVisible(l, cut, 3)]), [[true, false], [false, true]])
  assert.equal(applyEdits(d, [{ op: 'shift', layer: 'f', by: 1 }]).doc.boards[0]!.layers[2]!.start, 2)
  const pasted = applyEdits(d, [{ op: 'addBoard', name: 'two', preset: '1:1' }, { op: 'paste', board: 'two', layers: JSON.parse(JSON.stringify(lifted(d.boards[0]!, [d.boards[0]!.layers[1]!], 0))) }]).doc.boards[1]!
  assert.equal(names(pasted), 'g a')
  near(pasted.layers[0]!.center, [135, 135])
  assert.equal(pasted.layers[1]!.parent, pasted.layers[0]!.id)
})
test('a button fits its words, from its middle', () => {
  const d = doc(frame('f', [400, 400, 100, 100], { layout: { padding: [30, 10] } }), { op: 'add', type: 'text', in: 'f', props: { name: 't', text: 'Play free' } })
  assert.deepEqual(at(d, 'f').size, [151, 40])
  near(at(d, 'f').center, [450, 450])
  near(at(d, 't').center, [450, 450])
  assert.deepEqual(at(applyEdits(d, [{ op: 'set', layer: 't', props: { text: 'Play' } }]).doc, 'f').size, [101, 40])
})
test('a row, a column, what fills, and what is hidden', () => {
  const d = doc(frame('f', [0, 0, 500, 200], { layout: { hug: 'none', gap: 10, padding: 20, justify: 'start', align: 'start' } }),
    box('a', [0, 0, 100, 50], { in: 'f' }), box('b', [0, 0, 60, 80], { in: 'f', props: { fillWidth: true, fillHeight: true } }), box('c', [0, 0, 50, 50], { in: 'f' }))
  assert.deepEqual(['a', 'b', 'c'].map(n => [at(d, n).center, at(d, n).size]), [[[70, 45], [100, 50]], [[275, 100], [290, 160]], [[455, 45], [50, 50]]])
  const gone = applyEdits(d, [{ op: 'set', layer: 'a', props: { hidden: true } }]).doc
  near(at(gone, 'b').size, [400, 160])
  const between = applyEdits(d, [{ op: 'set', layer: 'b', props: { fillWidth: false } }, { op: 'set', layer: 'f', props: { layout: { justify: 'between', align: 'end' } } }]).doc
  near(at(between, 'c').center, [455, 155])
  near(at(between, 'b').center, [275, 100])
  // A card of a set width, as tall as its words.
  const card = doc(frame('f', [0, 0, 240, 10], { layout: { flow: 'column', hug: 'height', padding: 20, gap: 5 } }),
    { op: 'add', type: 'text', in: 'f', props: { name: 't', text: 'x'.repeat(35), fit: 'height', fillWidth: true } }, box('b', [0, 0, 50, 50], { in: 'f' }))
  assert.deepEqual([at(card, 't').size, at(card, 'f').size], [[200, 40], [240, 135]])
})
test('frames inside frames hug in turn', () => {
  const d = doc(frame('out', [0, 0, 1, 1], { layout: { flow: 'column', padding: 10, gap: 10 } }), frame('in', [0, 0, 1, 1], { layout: { padding: 5, gap: 0 } }, { in: 'out' }),
    box('a', [0, 0, 100, 40], { in: 'in' }), box('b', [0, 0, 60, 20], { in: 'out' }))
  assert.deepEqual([at(d, 'in').size, at(d, 'out').size], [[110, 50], [130, 100]])
})
test('words grow from the side they line up on', () => {
  const d = doc({ op: 'add', type: 'text', props: { name: 't', text: 'abcde', frame: [100, 100, 10, 20], align: 'left', fit: 'width' } })
  near([at(d, 't').center[0] - at(d, 't').size[0] / 2], [100])
})
test('nonsense layouts are refused, and the document says what is in what', () => {
  const d = doc(frame('f', [0, 0, 100, 100], { layout: {} }), box('a', [1, 2, 3, 4], { in: 'f' }))
  for (const layout of [{ flow: 'up' }, { hug: 'x' }, { gap: 'big' }, { colour: 1 }, { padding: [1] }]) assert.equal(applyEdits(d, [{ op: 'set', layer: 'f', props: { layout } }]).outcomes[0]!.ok, false)
  assert.equal(applyEdits(d, [{ op: 'set', layer: 'a', props: { layout: {} } }]).outcomes[0]!.ok, false)
  const [f, a] = describe(d).boards[0]!.layers
  assert.equal(a.in, f.id)
  assert.deepEqual(a.size, [3, 4])
})
