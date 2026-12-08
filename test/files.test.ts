import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rename, utimes, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { applyEdits } from '../src/core/edits.ts'
import { newLayer } from '../src/core/model.ts'
import { Settings, typedFolder } from '../src/server/settings.ts'
import { Store } from '../src/server/store.ts'

async function make() {
  const top = await mkdtemp(join(tmpdir(), 'msw-')), root = join(top, 'files'), bin = join(top, 'bin')
  await mkdir(bin)
  const s = new Store(root, async p => rename(p, join(bin, basename(p))))
  return { s, root, bin, names: async () => (await s.list()).map(f => f.name).sort() }
}
const saved = async (root: string, name: string) => JSON.parse(await readFile(join(root, name, 'project.json'), 'utf8'))

test('renaming the open file keeps its undo, and saves land in the new folder', async () => {
  const { s, root, names } = await make()
  await s.create('Ad')
  const edited = applyEdits(s.doc!, [{ op: 'add', type: 'text', props: { name: 'hi' } }]).doc
  // Not waited for: the rename has to fall in behind it.
  const saving = s.change(edited)
  await s.rename('Ad', 'Big Ad')
  await saving
  assert.deepEqual(await names(), ['Big Ad'])
  assert.equal(s.project, 'Big Ad')
  await s.undo()
  assert.equal((await saved(root, 'Big Ad')).boards[0].layers.length, 0)
  await s.rename('Big Ad', 'big ad')
  assert.deepEqual(await names(), ['big ad'])
})
test('a name already taken, or unusable, is refused and nothing moves', async () => {
  const { s, names } = await make()
  await s.create('A'); await s.create('B')
  for (const bad of ['B', 'fonts', 'a:b', 'a/b', '.x', '  ', 'x.']) await assert.rejects(s.rename('A', bad))
  await assert.rejects(s.create('A'))
  assert.deepEqual(await names(), ['A', 'B'])
})
test('a copy is its own file, without the exports', async () => {
  const { s, root, names } = await make()
  await s.create('A')
  await s.writeExport('A', 'A', new Uint8Array(3))
  await writeFile(join(root, 'A', 'media', 'x.png'), 'x')
  assert.equal(await s.duplicate('A'), 'A copy')
  assert.equal(await s.duplicate('A'), 'A copy 2')
  await assert.rejects(s.duplicate('A', 'A copy'))
  assert.deepEqual(await names(), ['A', 'A copy', 'A copy 2'])
  assert.deepEqual((await readdir(join(root, 'A copy'))).sort(), ['media', 'project.json'])
  assert.deepEqual(await readdir(join(root, 'A copy', 'media')), ['x.png'])
  assert.equal(s.project, 'A')
})
test('a deleted file goes to the Trash, and a late save does not bring it back', async () => {
  const { s, bin, names } = await make()
  await s.create('A')
  const doc = s.doc!
  const gone = s.trash('A')
  const late = s.change(doc).catch(() => {})
  await gone; await late
  assert.deepEqual(await names(), [])
  assert.deepEqual(await readdir(bin), ['A'])
  assert.equal(s.project, null)
  assert.equal(s.doc, null)
})
test('a Trash that fails leaves the file open', async () => {
  const { root } = await make()
  const s = new Store(root, async () => { throw new Error('no Trash') })
  await s.create('A')
  await assert.rejects(s.trash('A'))
  assert.equal(s.project, 'A')
  await s.change(s.doc!)
})
test('cleaning up takes only media nothing uses, undo included', async () => {
  const { s, root, bin } = await make()
  await s.create('A')
  for (const f of ['used.png', 'undone.png', 'stray.png']) await writeFile(join(root, 'A', 'media', f), f)
  const doc = (media: string) => { const d = structuredClone(s.doc!); d.boards[0]!.layers = [{ ...newLayer('image', d.boards[0]!), media }]; return d }
  await s.change(doc('undone.png')); await s.change(doc('used.png'))
  // Just copied in: it may be about to get its layer.
  assert.equal((await s.cleanUp('A')).count, 0)
  const clock = Date.now
  Date.now = () => clock() + 120_000
  try { assert.equal((await s.cleanUp('A')).count, 1) } finally { Date.now = clock }
  assert.deepEqual(await readdir(bin), ['stray.png'])
})
test('a thumbnail from before the last change is out of date', async () => {
  const { s, root } = await make()
  await s.create('A')
  assert.equal((await s.details())[0]!.thumbnail, null)
  const t = join(root, 'A', 'thumbnail.jpg')
  await writeFile(t, 'x')
  assert.ok((await s.details())[0]!.thumbnail)
  await utimes(t, 1, 1)
  assert.equal((await s.details())[0]!.thumbnail, null)
})
test('one unreadable file does not hide the rest', async () => {
  const { s, root } = await make()
  await s.create('A'); await s.create('B')
  await writeFile(join(root, 'B', 'project.json'), '{ oops')
  const all = await s.details()
  assert.equal(all.length, 2)
  assert.equal(all.find(f => f.name === 'B')!.width, 0)
})
test('exports and fonts stay inside their folders', async () => {
  const { s } = await make()
  for (const bad of ['../x.mp4', 'a/b.mp4', 'project.json']) assert.throws(() => s.exportPath('A', bad))
  await assert.rejects(s.addFont('../x.ttf', Buffer.from('OTTO')))
  await assert.rejects(s.addFont('x.ttf', Buffer.from('<html>')))
  await s.addFont('x.otf', Buffer.from('OTTO....'))
})
test('an example is added behind what is there, and never over it', async () => {
  const { s, root, names } = await make(), from = join(await mkdtemp(join(tmpdir(), 'msw-')), 'Example')
  await mkdir(join(from, 'media'), { recursive: true })
  for (const f of ['project.json', 'thumbnail.jpg', 'media/a.png']) await writeFile(join(from, f), '{}')
  await s.create('Mine')
  await s.addExample(from)
  assert.deepEqual((await s.list()).map(f => f.name), ['Mine', 'Example'])
  assert.deepEqual(await readdir(join(root, 'Example', 'media')), ['a.png'])
  await writeFile(join(root, 'Example', 'project.json'), '{"mine":1}')
  await s.addExample(from)
  assert.deepEqual(await saved(root, 'Example'), { mine: 1 })
  assert.deepEqual(await names(), ['Example', 'Mine'])
})
test('settings survive a restart and ignore nonsense', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'msw-')), 'deep', 'settings.json')
  const a = await new Settings(path).load()
  await a.set({ agents: false, preset: '7:7', duration: 9999, folder: 'relative' })
  const b = (await new Settings(path).load()).now
  assert.deepEqual([b.agents, b.preset, b.duration], [false, '9:16', 300])
  assert.equal(b.folder, join(homedir(), 'Media Stitch Web'))
  assert.equal(typedFolder('~/Videos/'), join(homedir(), 'Videos'))
  assert.throws(() => typedFolder('Videos'))
})
test('a named export never replaces another', async () => {
  const { s } = await make()
  await s.create('A')
  const paths = [await s.writeExport('A', 'v1', Buffer.from('x'), 'mp4', true), await s.writeExport('A', 'v1', Buffer.from('y'), 'mp4', true), await s.writeExport('A', 'v1', Buffer.from('z'))]
  assert.deepEqual(paths.map(p => basename(p)), ['v1.mp4', 'v1 (2).mp4', 'v1.mp4'])
})
test('an export has a name every computer can hold', async () => {
  const { s } = await make()
  await s.create('A')
  assert.equal(basename(await s.writeExport('A', 'Why? 9:16/v1', Buffer.from('x'))), 'Why- 9-16-v1.mp4')
})
