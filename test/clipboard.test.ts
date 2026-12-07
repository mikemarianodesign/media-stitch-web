import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { animationEdits, keyEdits } from '../src/core/clip.ts'
import { applyEdits } from '../src/core/edits.ts'
import { moves, newDoc, newLayer } from '../src/core/model.ts'
import { Store } from '../src/server/store.ts'

const start = () => applyEdits(newDoc('A', '1:1'), [
  { op: 'add', type: 'text', props: { name: 'title', text: 'Hi', frame: [100, 100, 400, 200], textColor: '#FF0000' } },
  { op: 'animate', layer: 'title', at: 0, duration: 1, from: { center: [300, 900], opacity: 0 }, to: { center: [300, 200], opacity: 1 }, easing: 'snap' },
  { op: 'add', type: 'rectangle', props: { name: 'box', frame: [500, 500, 100, 100] } },
  { op: 'addBoard', name: 'Two', preset: '9:16' },
]).doc

test('layers paste in place on another board, whole, with ids of their own', () => {
  const d = start(), was = d.boards[0]!.layers[0]!
  const r = applyEdits(d, [{ op: 'paste', board: 'Two', layers: JSON.parse(JSON.stringify([was])) }])
  const l = r.doc.boards[1]!.layers[0]!
  assert.notEqual(l.id, was.id)
  assert.deepEqual({ ...l, id: was.id }, was)
  assert.deepEqual(r.outcomes[0]!.ids, [l.id])
  const copied = applyEdits(d, [{ op: 'duplicate', layer: 'title', to: 'Two' }]).doc.boards[1]!.layers[0]!
  assert.deepEqual({ ...copied, id: was.id }, was)
})
test('pasting where the original is puts each copy beside the last', () => {
  let d = start()
  const box = d.boards[0]!.layers[1]!
  for (let i = 0; i < 2; i++) d = applyEdits(d, [{ op: 'paste', layers: [box] }]).doc
  assert.deepEqual(d.boards[0]!.layers.slice(1).map(l => l.center), [[550, 550], [590, 590], [630, 630]])
})
test('what would be out of sight is brought into it', () => {
  const d = start(), [title, box] = d.boards[0]!.layers as any
  const far = applyEdits(d, [{ op: 'paste', layers: [{ ...box, center: [4000, 3000] }] }]).doc.boards[0]!.layers.at(-1)!
  assert.deepEqual(far.center, [540, 540])
  const late = applyEdits(d, [{ op: 'paste', layers: [{ ...title, start: 8, keys: title.keys.map((k: any) => ({ ...k, time: k.time + 8 })) }] }]).doc.boards[0]!.layers.at(-1)!
  assert.equal(late.start, 0)
  assert.deepEqual(late.keys.map(k => k.time), [0, 1])
  // One that flies off is on the board for some of the time, and is left alone.
  const out = { ...box, keys: [{ time: 0, values: { center: [500, 500] }, in: 'ease', out: 'ease' }, { time: 1, values: { center: [-900, 500] }, in: 'ease', out: 'ease' }] }
  assert.deepEqual(applyEdits(d, [{ op: 'paste', board: 'Two', layers: [out] }]).doc.boards[1]!.layers[0]!.keys[1]!.values.center, [-900, 500])
})
test('a clipboard someone else wrote cannot put nonsense in the file', () => {
  const d = start(), image = { ...newLayer('image', d.boards[0]!), media: 'x.png' }
  for (const layers of [[{ type: 'script' }], [{ ...image, media: '../../secret' }], [{ ...image, media: null }], [{ ...image, size: ['a', 1] }], [{ ...image, keys: [{ time: 0, values: { center: 'x' }, in: 'ease', out: 'ease' }] }], 'no', [null], []]) {
    const r = applyEdits(d, [{ op: 'paste', layers }])
    assert.equal(r.outcomes[0]!.ok, false, JSON.stringify(layers))
    assert.equal(r.doc, d)
  }
  assert.ok(applyEdits(d, [{ op: 'paste', layers: [image] }]).outcomes[0]!.ok)
})
test('a board is copied whole, next to the one it came from', () => {
  const d = start(), a = d.boards[0]!
  const r = applyEdits(d, [{ op: 'duplicateBoard', board: a.id }, { op: 'pasteBoard', data: JSON.parse(JSON.stringify(a)) }])
  assert.deepEqual(r.doc.boards.map(b => b.name), ['Board 1', 'Board 2', 'Two', 'Board 3'])
  assert.deepEqual(r.doc.boards[1]!.layers.map(l => ({ ...l, id: '' })), a.layers.map(l => ({ ...l, id: '' })))
  assert.equal(new Set(r.doc.boards.flatMap(b => b.layers).map(l => l.id)).size, 6)
})
test('a keyframe pastes at the playhead, with only what the layer can use', () => {
  const d = start(), [title, box] = d.boards[0]!.layers
  const edits = keyEdits({ time: 0, values: { opacity: 0.5, fontSize: 90 }, in: 'bounce', out: 'linear' }, [title!, box!], 2)
  const out = applyEdits(d, edits).doc.boards[0]!.layers
  assert.deepEqual(out[0]!.keys.at(-1), { time: 2, values: { opacity: 0.5, fontSize: 90 }, in: 'bounce', out: 'linear' })
  assert.deepEqual(out[1]!.keys, [{ time: 2, values: { opacity: 0.5 }, in: 'bounce', out: 'linear' }])
})
test('an animation pastes as the same move, settling where the other layer is', () => {
  let d = start()
  d = applyEdits(d, [{ op: 'set', layer: 'box', props: { start: 2 } }]).doc
  const [title, box] = d.boards[0]!.layers
  const keys = applyEdits(d, animationEdits(title!, [box!], d.boards[0]!)).doc.boards[0]!.layers[1]!.keys
  assert.deepEqual(keys.map(k => [k.time, k.values]), [[2, { center: [550, 1250], opacity: 0 }], [3, { center: [550, 550], opacity: 1 }]])
  assert.equal(keys[1]!.in, 'snap')
})
test('pasting into another file brings the pictures along', async () => {
  const s = new Store(await mkdtemp(join(tmpdir(), 'msw-')))
  await s.create('From')
  await writeFile(join(s.dir('From'), 'media', 'p.png'), 'pic')
  await s.create('To')
  await s.borrow('From', ['p.png', 'p.png'])
  assert.equal(await readFile(join(s.dir('To'), 'media', 'p.png'), 'utf8'), 'pic')
  await assert.rejects(s.borrow('From', ['gone.png']), /no longer in From/)
  await assert.rejects(s.borrow('../x', ['p.png']), /usable/)
  await assert.rejects(s.borrow('From', ['../project.json']), /usable/)
})
test('pictures are exports too, and a still board is known from a moving one', async () => {
  const s = new Store(await mkdtemp(join(tmpdir(), 'msw-')))
  await s.create('Ad')
  for (const f of ['png', 'jpg', 'mp4']) await s.writeExport('Ad', 'Ad', Buffer.from('x'), f)
  await mkdir(join(s.dir('Ad'), 'exports', 'dir.png'))
  assert.deepEqual((await s.details())[0]!.exports.map(e => e.name).sort(), ['Ad.jpg', 'Ad.mp4', 'Ad.png'])
  assert.ok(s.exportPath('Ad', 'Ad.png'))
  for (const bad of ['../project.json', 'x.json', '.png']) assert.throws(() => s.exportPath('Ad', bad))
  assert.ok(moves(start().boards[0]!))
  assert.ok(!moves(start().boards[1]!))
})
