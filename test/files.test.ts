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

test('projects: files live in folders one deep, and move, rename and list with them', async () => {
  const { s, root, names } = await make()
  await s.create('Loose')
  await s.newProject('Brand')
  await s.create('Brand/Ad')
  // A file in a project that is not there yet makes the project.
  await s.create('Games/Reel')
  assert.deepEqual(await names(), ['Brand/Ad', 'Games/Reel', 'Loose'])
  assert.deepEqual((await s.projects()).map(p => [p.name, p.files]), [['Brand', 1], ['Games', 1]])
  assert.equal((await s.list()).find(f => f.name === 'Brand/Ad')!.project, 'Brand')
  assert.ok(await saved(root, join('Brand', 'Ad')))

  // Renaming keeps a file in its project; a slash in the new name is refused.
  await s.rename('Brand/Ad', 'Launch')
  await assert.rejects(s.rename('Brand/Launch', 'Games/Launch'))
  // Moving in and out keeps the name; the open file follows.
  await s.open('Loose')
  await s.moveFile('Loose', 'Brand')
  assert.equal(s.project, 'Brand/Loose')
  await s.moveFile('Brand/Launch', null)
  assert.deepEqual(await names(), ['Brand/Loose', 'Games/Reel', 'Launch'])
  await assert.rejects(s.moveFile('Launch', 'Games/x'))
  await assert.rejects(s.moveFile('Nothing', 'Games'), /No file/)
  await s.create('Games/Launch')
  await assert.rejects(s.moveFile('Launch', 'Games'), /already exists/)

  // A duplicate stays beside the original.
  assert.equal(await s.duplicate('Games/Reel'), 'Games/Reel copy')

  // Renaming a project carries the open file's name with it.
  await s.open('Brand/Loose')
  await s.renameProject('Brand', 'Studio')
  assert.equal(s.project, 'Studio/Loose')
  assert.equal(s.doc!.name, 'Studio/Loose')

  // Only an empty project goes to the bin; a project is never taken for a file or the reverse.
  await assert.rejects(s.trashProject('Studio'), /Move the files out/)
  await s.moveFile('Studio/Loose', null)
  await s.trashProject('Studio')
  assert.deepEqual((await s.projects()).map(p => p.name), ['Games'])
  await assert.rejects(s.newProject('Launch'), /already exists/)
  await assert.rejects(s.create('Launch/x'), /is a file/)
  await assert.rejects(s.newProject('fonts'))
})

test('cloud folders are found where each service keeps them', async () => {
  const { clouds, backedUpIn } = await import('../src/server/clouds.ts')
  const home = await mkdtemp(join(tmpdir(), 'msw-home-'))
  for (const p of ['Library/Mobile Documents/com~apple~CloudDocs', 'Library/CloudStorage/GoogleDrive-a@x.com/My Drive', 'Library/CloudStorage/Dropbox', 'Library/CloudStorage/OneDrive-Personal', 'Library/CloudStorage/OneDrive-Work'])
    await mkdir(join(home, p), { recursive: true })
  const mac = await clouds(home, 'darwin', {})
  assert.deepEqual(mac.map(p => p.name), ['iCloud Drive', 'Google Drive', 'Dropbox', 'OneDrive (Personal)', 'OneDrive (Work)'])
  assert.equal(backedUpIn(join(mac[0]!.path, 'Media Stitch Web', 'Ad'), mac)?.name, 'iCloud Drive')
  // A name that starts the same is not inside.
  assert.equal(backedUpIn(join(home, 'Library', 'CloudStorage', 'Dropbox Old'), mac), null)
  assert.equal(backedUpIn(join(home, 'Media Stitch Web'), mac), null)

  const win = await mkdtemp(join(tmpdir(), 'msw-win-'))
  await mkdir(join(win, 'OneDrive'), { recursive: true }); await mkdir(join(win, 'iCloudDrive'))
  assert.deepEqual((await clouds(win, 'win32', { OneDrive: join(win, 'OneDrive') })).map(p => p.name), ['iCloud Drive', 'OneDrive'])
  assert.deepEqual(await clouds(await mkdtemp(join(tmpdir(), 'msw-none-')), 'darwin', {}), [])
})

test('moving the files folder copies, checks, carries on there, and bins the old one', async () => {
  const { s, root, bin } = await make()
  await s.create('Brand/Logo')
  await writeFile(join(root, 'Brand', 'Logo', 'media', 'a.svg'), '<svg/>').catch(async () => { await mkdir(join(root, 'Brand', 'Logo', 'media')); await writeFile(join(root, 'Brand', 'Logo', 'media', 'a.svg'), '<svg/>') })
  await s.create('Loose')
  await s.open('Brand/Logo')
  const cloud = await mkdtemp(join(tmpdir(), 'msw-cloud-'))
  // Something already called that is left alone.
  await mkdir(join(cloud, 'files'))
  const to = await s.relocate(cloud)
  assert.equal(to, join(cloud, 'files 2'))
  assert.equal(s.root, to)
  assert.equal(s.project, 'Brand/Logo')
  assert.equal(await readFile(join(to, 'Brand', 'Logo', 'media', 'a.svg'), 'utf8'), '<svg/>')
  assert.deepEqual((await s.list()).map(f => f.name).sort(), ['Brand/Logo', 'Loose'])
  assert.deepEqual(await readdir(bin), ['files'])
  await assert.rejects(readdir(root))

  // Into itself, or somewhere that is not there, moves nothing.
  await assert.rejects(s.relocate(join(to, 'Brand')), /inside the files folder/)
  await assert.rejects(s.relocate(join(cloud, 'nowhere')), /There is no folder/)
  assert.equal(s.root, to)
})

test('a file the cloud has offloaded is fetched, never read while listing, and opens once it is back', async () => {
  const top = await mkdtemp(join(tmpdir(), 'msw-')), root = join(top, 'files'), away = new Set<string>(), fetched: string[] = []
  const s = new Store(root, async () => {}, {
    away: async p => away.has(p),
    // The cloud brings it back a moment later.
    fetch: dir => { fetched.push(dir); setTimeout(() => { for (const p of [...away]) if (p.startsWith(dir)) away.delete(p) }, 300) },
  })
  await s.create('Brand/Logo')
  await s.create('Here')
  const dir = join(root, 'Brand', 'Logo')
  await mkdir(join(dir, 'media'), { recursive: true }); await writeFile(join(dir, 'media', 'a.png'), 'x')
  // Listing reads what it is from project.json; an offloaded one is not read, and says where it is coming from.
  away.add(join(dir, 'project.json'))
  const listed = await s.details(), logo = listed.find(f => f.name === 'Brand/Logo')! as any
  assert.equal(logo.downloading, 'the cloud')
  assert.equal(listed.find(f => f.name === 'Here')!.width, 1080)
  assert.deepEqual(fetched, [dir])
  // Opening waits for all of it, its pictures included.
  away.add(join(dir, 'media', 'a.png'))
  await s.open('Brand/Logo')
  assert.equal(s.project, 'Brand/Logo')
  assert.equal(away.size, 0)
})
