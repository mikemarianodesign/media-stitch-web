// Files on disk: <workspace>/<project>/project.json, media/ and exports/.

import { copyFile, mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, extname, join } from 'node:path'
import { imageSizeFromFile } from 'image-size/fromFile'
import { ALL_FORMATS, FilePathSource, Input } from 'mediabunny'
import { decode, newDoc, type Doc } from '../core/model.ts'

const KINDS: Record<string, 'image' | 'video' | 'audio'> = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image', '.svg': 'image',
  '.mp4': 'video', '.mov': 'video', '.m4v': 'video', '.webm': 'video',
  '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.aac': 'audio',
}

export class Store {
  readonly root: string
  project: string | null = null
  doc: Doc | null = null
  private history: Doc[] = []
  private future: Doc[] = []
  /** Grows with every change, across restarts, so the page knows which of its edits have landed. */
  rev = Date.now()
  private saving: Promise<void> = Promise.resolve()

  constructor(root: string) { this.root = root }

  dir(project: string) {
    // A name is user input on its way to a path.
    if (!/^[^/\\\0]+$/.test(project) || project.startsWith('.')) throw new Error('That is not a usable file name')
    return join(this.root, project)
  }

  async list() {
    await mkdir(this.root, { recursive: true })
    const out: { name: string; modified: string }[] = []
    for (const e of await readdir(this.root, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      const s = await stat(join(this.root, e.name, 'project.json')).catch(() => null)
      if (s) out.push({ name: e.name, modified: s.mtime.toISOString() })
    }
    return out.sort((a, b) => b.modified.localeCompare(a.modified))
  }

  async create(name: string, preset?: string) {
    const dir = this.dir(name)
    if (await stat(dir).catch(() => null)) throw new Error(`"${name}" already exists`)
    await mkdir(join(dir, 'media'), { recursive: true })
    await this.saving
    this.project = name; this.doc = newDoc(name, preset); this.history = []; this.future = []; this.rev++
    await this.save()
  }

  async open(name: string) {
    const doc = decode(JSON.parse(await readFile(join(this.dir(name), 'project.json'), 'utf8').catch(() => { throw new Error(`No file called "${name}"`) })))
    await this.saving
    doc.name = name
    this.project = name; this.doc = doc; this.history = []; this.future = []; this.rev++
  }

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

  private save() {
    const path = join(this.dir(this.project!), 'project.json'), text = JSON.stringify(this.doc, null, 2) + '\n'
    // In order, and never half written: a crash leaves the old file or the new one.
    this.saving = this.saving.catch(() => {}).then(async () => { await writeFile(path + '.tmp', text); await rename(path + '.tmp', path) })
    return this.saving
  }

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
    if (path !== dest) await copyFile(path, dest)
    return { kind, file, ...info }
  }

  async lastExport(): Promise<string | null> {
    if (!this.project) return null
    const dir = join(this.dir(this.project), 'exports')
    const found = await Promise.all((await readdir(dir).catch(() => [])).filter(f => f.endsWith('.mp4')).map(async f => ({ path: join(dir, f), at: (await stat(join(dir, f))).mtimeMs })))
    return found.sort((a, b) => b.at - a.at)[0]?.path ?? null
  }

  async writeExport(project: string, name: string, data: Uint8Array) {
    const dir = join(this.dir(project), 'exports')
    await mkdir(dir, { recursive: true })
    const path = join(dir, name.replace(/[/\\\0]/g, '-') + '.mp4')
    await writeFile(path, data)
    return path
  }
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
