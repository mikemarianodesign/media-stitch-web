// Files on disk: <workspace>/<file>/project.json, media/ and exports/.
// A project is a folder of files, one level deep: <workspace>/<project>/<file>/. A file in one is named "Project/File".

import { constants, copyFile, cp, mkdir, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, extname, join } from 'node:path'
import { imageSizeFromFile } from 'image-size/fromFile'
import { ALL_FORMATS, FilePathSource, Input } from 'mediabunny'
import moveToTrash from 'trash'
import { isMediaName } from '../core/edits.ts'
import { decode, newDoc, type Doc } from '../core/model.ts'
import { move } from './move.ts'
import { backedUpIn, clouds, offload, within, type Offload } from './clouds.ts'

const KINDS: Record<string, 'image' | 'video' | 'audio'> = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image', '.svg': 'image',
  '.mp4': 'video', '.mov': 'video', '.m4v': 'video', '.webm': 'video',
  '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.aac': 'audio',
}

const EXPORT = /.\.(mp4|png|jpg)$/

export class Store {
  root: string
  /** The open file. A save holds on to this, so it follows a rename and stops at a delete. */
  private file: { name: string; gone?: boolean } | null = null
  doc: Doc | null = null
  private history: Doc[] = []
  private future: Doc[] = []
  /** Grows with every change, across restarts, so the page knows which of its edits have landed. */
  rev = Date.now()
  private saving: Promise<unknown> = Promise.resolve()
  private bin: (path: string) => Promise<void>

  private cloud: Offload

  constructor(root: string, bin = (path: string) => moveToTrash(path, { glob: false }), cloud = offload) { this.root = root; this.bin = bin; this.cloud = cloud }

  /** A file's own parts the cloud has taken off this computer: what it is and its pictures, not its exports. */
  private async away(name: string, all = true): Promise<boolean> {
    const dir = this.dir(name), checks = [join(dir, 'project.json')]
    if (all) checks.push(join(dir, 'thumbnail.jpg'), ...(await readdir(join(dir, 'media')).catch(() => [])).map(f => join(dir, 'media', f)))
    for (const p of checks) if (await this.cloud.away(p)) return true
    return false
  }
  private async whereFrom() { return backedUpIn(this.root, await clouds())?.name ?? 'the cloud' }

  get project(): string | null { return this.file?.name ?? null }
  /** Once every save asked for so far has landed. */
  settle() { return this.saving }

  dir(name: string) {
    // A name is user input on its way to a path: one folder deep at most, and nothing that climbs out.
    const parts = name.split('/')
    if (parts.length > 2 || parts.some(p => !/^[^/\\\0]+$/.test(p) || p.startsWith('.'))) throw new Error('That is not a usable file name')
    return join(this.root, ...parts)
  }
  /** The project a file is in, and its own name. */
  static parts(name: string): [project: string | null, leaf: string] {
    const i = name.indexOf('/')
    return i < 0 ? [null, name] : [name.slice(0, i), name.slice(i + 1)]
  }
  static join = (project: string | null | undefined, leaf: string) => project ? `${project}/${leaf}` : leaf
  private static usable(part: string, what = 'file') {
    if (/[<>:"|?*\/\\\x00-\x1f]|\.$/.test(part) || part.length > 100 || part.startsWith('.') || !part.trim()) throw new Error(`That is not a usable ${what} name`)
  }

  /** A name being given to a file, which other computers have to be able to hold too. */
  private async free(name: string, from?: string): Promise<string> {
    const [project, leaf] = Store.parts(name.trim())
    name = Store.join(project?.trim(), leaf.trim())
    Store.usable(leaf.trim())
    if (project !== null) await this.isProject(project.trim())
    else if (leaf.trim().toLowerCase() === 'fonts') throw new Error('That is not a usable file name')
    const dir = this.dir(name)
    const there = await stat(dir).catch(() => null)
    // "my ad" to "My Ad" finds itself on most computers.
    if (there && !(from && there.ino === (await stat(this.dir(from))).ino)) throw new Error(`"${name}" already exists`)
    return name
  }

  /** Every file, in its project or not, the latest first. */
  async list() {
    return (await this.scan()).files
  }
  /** The projects, with how many files each holds; an empty one too. */
  async projects() {
    return (await this.scan()).projects
  }
  private async scan() {
    await mkdir(this.root, { recursive: true })
    const files: { name: string; project: string | null; modified: string }[] = [], projects: { name: string; files: number; modified: string }[] = []
    const fileIn = async (dir: string) => (await stat(join(dir, 'project.json')).catch(() => null))?.mtime.toISOString()
    for (const e of await readdir(this.root, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'fonts') continue
      const at = join(this.root, e.name), m = await fileIn(at)
      if (m) { files.push({ name: e.name, project: null, modified: m }); continue }
      const project = { name: e.name, files: 0, modified: (await stat(at)).mtime.toISOString() }
      for (const f of await readdir(at, { withFileTypes: true })) {
        if (!f.isDirectory() || f.name.startsWith('.')) continue
        const fm = await fileIn(join(at, f.name))
        if (!fm) continue
        files.push({ name: `${e.name}/${f.name}`, project: e.name, modified: fm })
        project.files++
        if (fm > project.modified) project.modified = fm
      }
      projects.push(project)
    }
    const latest = (a: { modified: string }, b: { modified: string }) => b.modified.localeCompare(a.modified)
    return { files: files.sort(latest), projects: projects.sort((a, b) => a.name.localeCompare(b.name)) }
  }

  // MARK: projects

  /** A folder of files, not a file. */
  private async isProject(name: string) {
    Store.usable(name, 'project')
    if (name.toLowerCase() === 'fonts') throw new Error('That is not a usable project name')
    const dir = this.dir(name)
    if (!(await stat(dir).catch(() => null))?.isDirectory()) throw new Error(`No project called "${name}"`)
    if (await stat(join(dir, 'project.json')).catch(() => null)) throw new Error(`"${name}" is a file, not a project`)
  }
  async newProject(name: string) {
    name = name.trim()
    Store.usable(name, 'project')
    if (name.toLowerCase() === 'fonts') throw new Error('That is not a usable project name')
    if (await stat(this.dir(name)).catch(() => null)) throw new Error(`"${name}" already exists`)
    await mkdir(this.dir(name), { recursive: true })
    return name
  }
  async renameProject(name: string, to: string) {
    await this.isProject(name)
    to = to.trim()
    Store.usable(to, 'project')
    if (to.toLowerCase() === 'fonts') throw new Error('That is not a usable project name')
    const there = await stat(this.dir(to)).catch(() => null)
    if (there && there.ino !== (await stat(this.dir(name))).ino) throw new Error(`"${to}" already exists`)
    await this.turn(async () => {
      await move(this.dir(name), this.dir(to))
      const [p, leaf] = this.file ? Store.parts(this.file.name) : [null, '']
      if (this.file && p === name) { this.file.name = Store.join(to, leaf); this.doc = { ...this.doc!, name: this.file.name }; this.rev++ }
    })
    return to
  }
  /** Only an empty one: what is in it is the person's work, and deciding about that belongs to them. */
  async trashProject(name: string) {
    await this.isProject(name)
    if ((await this.list()).some(f => f.project === name)) throw new Error(`Move the files out of "${name}" first`)
    await this.turn(() => this.bin(this.dir(name)))
  }
  /** Into a project, or with project null out to the top. Its name stays its own. */
  async moveFile(name: string, project: string | null) {
    await this.read(name)
    // As with making a file: a project that is not there yet is made.
    if (project && !await stat(this.dir(project.trim())).catch(() => null)) await this.newProject(project)
    const to = await this.free(Store.join(project, Store.parts(name)[1]))
    if (to === name) return to
    await this.turn(async () => {
      await move(this.dir(name), this.dir(to))
      if (this.file?.name === name) { this.file.name = to; this.doc = { ...this.doc!, name: to }; this.rev++ }
    })
    return to
  }

  /** Put a copy of an example with the person's own files, behind them, unless they have one by that name. */
  async addExample(from: string) {
    const name = basename(from), dest = this.dir(name), coming = join(this.root, `.${name}`)
    if (await stat(dest).catch(() => null)) return
    const oldest = (await this.list()).at(-1)
    await rm(coming, { recursive: true, force: true })
    await cp(from, coming, { recursive: true })
    if (oldest) for (const f of ['project.json', 'thumbnail.jpg']) { const t = Date.parse(oldest.modified) / 1000 - 1; await utimes(join(coming, f), t, t) }
    await move(coming, dest)
  }

  // MARK: opening

  async create(name: string, preset?: string, duration?: number) {
    // Making a file in a project that is not there yet makes the project.
    const [project] = Store.parts(name.trim())
    if (project && !await stat(this.dir(project.trim())).catch(() => null)) await this.newProject(project)
    name = await this.free(name)
    await mkdir(join(this.dir(name), 'media'), { recursive: true })
    await this.saving
    this.hold(name, newDoc(name, preset, duration))
    await this.save()
  }

  /** `patience` is how long to wait for a file the cloud has offloaded: none at startup, where another will do. */
  async open(name: string, patience = 30_000) {
    // A file the cloud has offloaded is fetched first, all of it, rather than opened with its pictures missing.
    if (await this.away(name)) {
      this.cloud.fetch(this.dir(name))
      for (const end = Date.now() + patience; await this.away(name);) {
        if (Date.now() > end) throw new Error(`"${Store.parts(name)[1]}" is still downloading from ${await this.whereFrom()}. Try again in a moment.`)
        await new Promise(r => setTimeout(r, 500))
      }
    }
    const doc = await this.read(name)
    await this.saving
    this.hold(name, doc)
  }

  async read(name: string): Promise<Doc> {
    const doc = decode(JSON.parse(await readFile(join(this.dir(name), 'project.json'), 'utf8').catch(() => { throw new Error(`No file called "${name}"`) })))
    doc.name = name
    return doc
  }

  private hold(name: string | null, doc: Doc | null) {
    this.file = name === null ? null : { name }
    this.doc = doc; this.history = []; this.future = []; this.rev++
  }

  /** Keep files somewhere else from now on. What is here stays here. */
  async use(root: string) {
    if (await stat(join(root, 'project.json')).catch(() => null)) throw new Error('That is a file. Pick the folder it is in.')
    await mkdir(root, { recursive: true }).catch(() => { throw new Error(`Cannot make ${root}`) })
    const test = join(root, '.media-stitch-web')
    await writeFile(test, '').catch(() => { throw new Error(`Cannot save in ${root}`) })
    await rm(test)
    await this.saving
    this.hold(null, null)
    this.root = root
    await this.openLatest()
  }

  /** The newest file that is on this computer, rather than waiting on one the cloud has to send back. */
  async openLatest() {
    for (const f of await this.list()) if (await this.open(f.name, 0).then(() => true, () => false)) return f.name
    return null
  }

  /** Move every file to a folder inside `to`, then work from there. Copied, checked, and only then is the old folder
   *  put in the bin, so a move that fails part way leaves everything where it was. Returns the new folder. */
  async relocate(to: string): Promise<string> {
    const from = this.root, name = basename(from) || 'Media Stitch Web'
    if (!(await stat(to).catch(() => null))?.isDirectory()) throw new Error(`There is no folder ${to}`)
    let target = join(to, name)
    for (let n = 2; await stat(target).catch(() => null); n++) target = join(to, `${name} ${n}`)
    if (within(target, from) || within(from, target)) throw new Error('That is inside the files folder already')
    await this.saving
    const open = this.project
    // On APFS and Btrfs a copy can share the bytes until either changes, so even gigabytes take a moment.
    await cp(from, target, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE })
      .catch(async e => { await rm(target, { recursive: true, force: true }).catch(() => {}); throw new Error(`Could not copy the files: ${e.message}`) })
    const [a, b] = await Promise.all([sizes(from), sizes(target)]), missing = [...a].filter(([p, n]) => b.get(p) !== n)
    if (missing.length) {
      await rm(target, { recursive: true, force: true }).catch(() => {})
      throw new Error(`The copy was not complete (${missing[0]![0]}), so nothing was moved`)
    }
    await this.use(target)
    if (open) await this.open(open).catch(() => {})
    // The bin, not gone: a person can still get it back.
    await this.bin(from).catch(() => {})
    return target
  }

  // MARK: changing

  /** One call is one undo step. */
  async change(doc: Doc) {
    if (this.doc) this.history = [...this.history.slice(-99), this.doc]
    this.future = []
    await this.become(doc)
  }
  async undo() { return this.step(this.history, this.future) }
  async redo() { return this.step(this.future, this.history) }

  private async step(from: Doc[], to: Doc[]) {
    const next = from.pop()
    if (!next) return false
    to.push(this.doc!)
    await this.become(next)
    return true
  }
  private async become(doc: Doc) {
    this.doc = doc
    this.rev++
    await this.save()
  }

  /** One thing at a time, in order, whether or not the one before worked. */
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const p = this.saving.then(f)
    this.saving = p.catch(() => {})
    return p
  }
  private save() {
    const file = this.file!, text = JSON.stringify(this.doc, null, 2) + '\n'
    return this.turn(async () => {
      if (file.gone) return
      const path = join(this.dir(file.name), 'project.json')
      // Never half written: a crash leaves the old file or the new one.
      await writeFile(path + '.tmp', text); await move(path + '.tmp', path)
    })
  }

  // MARK: looking after files

  /** Everything the Files screen shows. */
  async details() {
    const trouble = { width: 0, height: 0, duration: 0, unused: 0 }
    return Promise.all((await this.list()).map(async f => {
      const dir = this.dir(f.name)
      // Reading an offloaded file would wait for it. Its card says so instead, and the download starts.
      if (await this.away(f.name, false) || await this.cloud.away(join(dir, 'thumbnail.jpg'))) {
        this.cloud.fetch(dir)
        return { ...f, ...trouble, size: 0, exports: [], thumbnail: null, downloading: await this.whereFrom() }
      }
      const thumb = await stat(join(dir, 'thumbnail.jpg')).catch(() => null)
      const b = await this.read(f.name).then(d => d.boards[0]!).catch(() => null)
      const parts = ['', 'media', 'exports'], found = await Promise.all(parts.map(p => inside(join(dir, p))))
      return {
        ...f, ...(b ? { width: b.width, height: b.height, duration: b.duration, unused: total(await this.unused(f.name)) } : trouble),
        size: found.reduce((s, p) => s + total(p), 0),
        exports: found[2]!.filter(e => EXPORT.test(e.name)).map(e => ({ name: e.name, size: e.size, modified: new Date(e.at).toISOString() })).sort((a, b) => b.modified.localeCompare(a.modified)),
        thumbnail: thumb && thumb.mtime.toISOString() >= f.modified ? thumb.mtimeMs : null,
      }
    }))
  }

  /** A new name in the same project. */
  async rename(name: string, to: string) {
    if (to.includes('/')) throw new Error('That is not a usable file name')
    to = await this.free(Store.join(Store.parts(name)[0], to), name)
    await this.turn(async () => {
      await move(this.dir(name), this.dir(to))
      if (this.file?.name === name) { this.file.name = to; this.doc = { ...this.doc!, name: to }; this.rev++ }
    })
    return to
  }

  /** A copy, without the exports, which belong to the one that made them. */
  async duplicate(name: string, as?: string): Promise<string> {
    const from = this.dir(name)
    await this.read(name)
    if (as) as = await this.free(as.includes('/') ? as : Store.join(Store.parts(name)[0], as))
    for (let n = 1; !as; n++) as = await this.free(`${name} copy${n > 1 ? ` ${n}` : ''}`).catch(e => { if (/exists/.test(e.message)) return undefined; throw e })
    const to = this.dir(as)
    await this.turn(() => cp(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE, filter: p => p !== join(from, 'exports') && !p.endsWith('.tmp') }))
    return as
  }

  /** To the Trash, so it can be had back. */
  async trash(name: string) {
    const dir = this.dir(name)
    await this.read(name)
    const file = this.file?.name === name ? this.file : null
    await this.turn(async () => {
      await this.bin(dir)
      if (file) file.gone = true
    })
    if (file && this.file === file) this.hold(null, null)
  }

  /** Media no layer uses. Undo can bring a layer back, so the open file's history counts too. */
  private async unused(name: string): Promise<Entry[]> {
    const docs = this.file?.name === name ? [this.doc!, ...this.history, ...this.future] : [await this.read(name)]
    const used = new Set(docs.flatMap(d => d.boards).flatMap(b => b.layers).flatMap(l => [l.media, l.cutout]))
    // Something just copied in may not have its layer yet.
    return (await inside(join(this.dir(name), 'media'))).filter(e => !used.has(e.name) && !e.name.startsWith('.') && Date.now() - e.born > 60_000)
  }
  async cleanUp(name: string): Promise<{ count: number; size: number }> {
    const found = await this.unused(name)
    for (const e of found) await this.bin(join(this.dir(name), 'media', e.name))
    return { count: found.length, size: total(found) }
  }

  exportPath(project: string, file: string) {
    if (!/^[^/\\\0]+$/.test(file) || !EXPORT.test(file)) throw new Error('No such export')
    return join(this.dir(project), 'exports', file)
  }
  async trashExport(project: string, file: string) {
    const path = this.exportPath(project, file)
    await stat(path)
    await this.bin(path)
  }

  async addFont(name: string, data: Uint8Array) {
    if (!/^[^/\\\0]+\.(ttf|otf)$/i.test(name) || name.startsWith('.')) throw new Error('A font is a .ttf or .otf file')
    const start = Buffer.from(data.subarray(0, 4)).toString('latin1')
    if (!['\x00\x01\x00\x00', 'OTTO', 'true'].includes(start)) throw new Error(`${name} is not a font this can use`)
    await mkdir(join(this.root, 'fonts'), { recursive: true })
    await writeFile(join(this.root, 'fonts', name), data)
  }
  async trashFont(name: string) {
    if (!/^[^/\\\0]+\.(ttf|otf)$/i.test(name)) throw new Error('No such font')
    const path = join(this.root, 'fonts', name)
    await stat(path)
    await this.bin(path)
  }

  // MARK: media

  /** Copied in, never referenced. The same bytes are stored once. */
  async importFile(path: string) {
    const kind = KINDS[extname(path).toLowerCase()]
    if (!kind) throw new Error(`Cannot import ${extname(path) || 'a file with no extension'}; one of ${Object.keys(KINDS).join(' ')}`)
    const data = await readFile(path).catch(() => { throw new Error(`Cannot read ${path}`) })
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 8)
    const file = basename(path).startsWith(hash) ? basename(path) : `${hash}-${basename(path)}`
    const dest = join(this.dir(this.project!), 'media', file)
    const info = await probe(path, kind)
    await mkdir(join(this.dir(this.project!), 'media'), { recursive: true })
    // Put there whole, and only once: the page may be reading the one that is there.
    const size = async (p: string) => (await stat(p).catch(() => null))?.size
    if (path !== dest && await size(dest) !== await size(path)) { await copyFile(path, dest + '.tmp'); await move(dest + '.tmp', dest) }
    return { kind, file, ...info }
  }

  /** A picture's cut-out, if there is one. It is named after the picture, so it is only ever made once. */
  cutoutOf = (media: string) => `cutout-${media.replace(/\.[^.]+$/, '')}.png`
  async hasCutout(project: string, media: string) { return !!await stat(join(this.dir(project), 'media', this.cutoutOf(media))).catch(() => null) }
  async keepCutout(project: string, media: string, data: Buffer) {
    const dest = join(this.dir(project), 'media', this.cutoutOf(media))
    await writeFile(dest + '.tmp', data)
    await move(dest + '.tmp', dest)
  }

  /** Bring what pasted layers show over from the file they were copied in. */
  async borrow(from: string, media: string[]) {
    const to = join(this.dir(this.project!), 'media'), source = join(this.dir(from), 'media')
    await mkdir(to, { recursive: true })
    for (const m of new Set(media)) {
      if (!isMediaName(m)) throw new Error('That is not a usable file name')
      if (await stat(join(to, m)).catch(() => null)) continue
      await copyFile(join(source, m), join(to, m), constants.COPYFILE_FICLONE).catch(() => { throw new Error(`${m.replace(/^[0-9a-f]{8}-/, '')} is no longer in ${from}`) })
    }
  }

  async lastExport(): Promise<string | null> {
    if (!this.project) return null
    const dir = join(this.dir(this.project), 'exports')
    const found = (await inside(dir)).filter(e => e.name.endsWith('.mp4')).sort((a, b) => b.at - a.at)
    return found[0] ? join(dir, found[0].name) : null
  }

  /** `keep`: never over one already there. */
  /** A file of a project's own pictures, to export as it is. */
  mediaBytes(project: string, file: string) {
    if (/[/\\]|^\.\.?$/.test(file)) throw new Error('Not a media file')
    return readFile(join(this.dir(project), 'media', file))
  }

  async writeExport(project: string, name: string, data: Uint8Array, format = 'mp4', keep = false) {
    const dir = join(this.dir(project), 'exports')
    await mkdir(dir, { recursive: true })
    // What Windows will not have in a name: there a colon, as in "9:16", loses the file.
    const stem = join(dir, name.replace(/[<>:"|?*/\\\x00-\x1f]/g, '-'))
    for (let n = 1; ; n++) {
      const path = `${stem}${n > 1 ? ` (${n})` : ''}.${format}`
      try { await writeFile(path, data, { flag: keep ? 'wx' : 'w' }) } catch (e) { if (keep && (e as NodeJS.ErrnoException).code === 'EEXIST') continue; throw e }
      return path
    }
  }
}

/** Every file under a folder and its size, by its path inside it. */
async function sizes(dir: string): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue
    const p = join(e.parentPath, e.name)
    out.set(p.slice(dir.length), (await stat(p)).size)
  }
  return out
}

interface Entry { name: string; size: number; at: number; born: number }
const total = (es: Entry[]) => es.reduce((s, e) => s + e.size, 0)
async function inside(dir: string): Promise<Entry[]> {
  const es = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out = await Promise.all(es.filter(e => e.isFile()).map(async e => {
    const s = await stat(join(dir, e.name)).catch(() => null)
    // ctime, since a copy keeps the date of what it was copied from.
    return s && { name: e.name, size: s.size, at: s.mtimeMs, born: s.ctimeMs }
  }))
  return out.filter(e => !!e)
}

async function probe(path: string, kind: string): Promise<{ width: number; height: number; duration: number }> {
  if (kind === 'image') {
    const s = await imageSizeFromFile(path)
    // A phone photo stored on its side.
    const turned = (s.orientation ?? 1) >= 5
    return { width: turned ? s.height : s.width, height: turned ? s.width : s.height, duration: 0 }
  }
  const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(path) })
  try {
    const duration = await input.computeDuration()
    if (kind === 'audio') return { width: 0, height: 0, duration }
    const v = await input.getPrimaryVideoTrack()
    if (!v) throw new Error('That file has no picture')
    return { width: await v.getDisplayWidth(), height: await v.getDisplayHeight(), duration }
  } finally { input.dispose() }
}
