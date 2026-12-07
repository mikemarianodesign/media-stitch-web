import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { newDoc, newLayer, shownMedia } from '../src/core/model.ts'
import { mask } from '../src/server/model.ts'
import { Store } from '../src/server/store.ts'

const d = newDoc('A', '1:1'), photo = { ...newLayer('image', d.boards[0]!), media: 'x.jpg', cutout: 'cutout-x.png', cutoutOn: true }

test('a picture shows its cut-out only while that is on', () => {
  assert.equal(shownMedia(photo), 'cutout-x.png')
  assert.equal(shownMedia({ ...photo, cutoutOn: false }), 'x.jpg')
  assert.equal(shownMedia({ ...photo, cutout: null }), 'x.jpg')
})
test('a pasted picture keeps its cut-out, which can be turned off', () => {
  const r = applyEdits(d, [{ op: 'paste', layers: [photo] }]), l = r.doc.boards[0]!.layers[0]!
  assert.deepEqual([l.cutout, l.cutoutOn], ['cutout-x.png', true])
  assert.equal(shownMedia(applyEdits(r.doc, [{ op: 'set', layer: l.id, props: { cutoutOn: false } }]).doc.boards[0]!.layers[0]!), 'x.jpg')
  assert.equal(applyEdits(d, [{ op: 'paste', layers: [{ ...photo, cutout: '../secret' }] }]).outcomes[0]!.ok, false)
})
test('a cut-out is kept once, beside its picture', async () => {
  const s = new Store(await mkdtemp(join(tmpdir(), 'cut-')))
  await mkdir(join(s.dir('A'), 'media'), { recursive: true })
  assert.equal(await s.hasCutout('A', 'x.jpg'), false)
  await s.keepCutout('A', 'x.jpg', Buffer.from('png'))
  assert.equal(await s.hasCutout('A', 'x.jpg'), true)
  assert.deepEqual(await readdir(join(s.dir('A'), 'media')), ['cutout-x.png'])
})
test('something that is not a photo downloads nothing', async () => {
  await assert.rejects(mask('/nowhere', Buffer.alloc(9), () => assert.fail()), /not a photo/)
})
