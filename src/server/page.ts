// The browser tab. It does all the drawing; the server asks and it posts back.

import type { ServerResponse } from 'node:http'
import { moves, newID, type Board, type Doc } from '../core/model.ts'
import type { Beat } from '../core/beat.ts'
import { made, type Made } from '../core/critique.ts'
import type { Store } from './store.ts'

export const FORMATS = ['mp4', 'png', 'jpg'] as const
export interface Output { name?: string; format?: (typeof FORMATS)[number]; time?: number; scale?: number; asMixed?: boolean }
export interface Heard { music: { beat: Beat; beats: number[]; bars: boolean } | null; peak: number; at: number; levels: (number | null)[] }
interface Job { id: string; path?: string; paths?: string[]; said?: string; error?: string; done: Promise<unknown>; waiting?: number }
/** Layers exported on their own: a scale or a width in pixels, room round each, and an SVG's own file beside its picture. */
export interface LayersOut { format?: 'png' | 'jpg'; time?: number; scale?: number; width?: number; padding?: number; svg?: boolean }

export class Page {
  private tabs: ServerResponse[] = []
  /** Tabs on a phone: they show the file, but the drawing for exports and agents is done elsewhere if it can be. */
  private phones = new WeakSet<ServerResponse>()
  private waiting = new Map<string, { tab: ServerResponse; ok: (v: any) => void; fail: (e: Error) => void }>()
  private jobs = new Map<string, Job>()
  /** Files with an export under way, which has to be able to find its folder at the end. */
  readonly exporting: string[] = []
  /** What is in each video exported since this started. */
  private made = new Map<string, Made>()
  readonly watching = new Map<string, string>()
  private store: Store
  private address: string

  constructor(store: Store, address: string) { this.store = store; this.address = address }

  join(res: ServerResponse, phone = false) {
    if (phone) this.phones.add(res)
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    this.tabs.push(res)
    this.send(res, this.state())
    res.on('close', () => {
      this.tabs = this.tabs.filter(t => t !== res)
      for (const [id, w] of this.waiting) if (w.tab === res) { this.waiting.delete(id); w.fail(new Error('The browser tab was closed')) }
    })
  }

  get open() { return this.tabs.length > 0 }
  private send(tab: ServerResponse, m: unknown) { tab.write(`data: ${JSON.stringify(m)}\n\n`) }
  private state(note?: string, tag?: string) { return { type: 'doc', project: this.store.project ?? '', doc: this.store.doc, rev: this.store.rev, note, tag } }
  /** `tag` names the hand edit this carries, so the page that made it can stop drawing its own copy. */
  show(note?: string, tag?: string) { for (const t of this.tabs) this.send(t, this.state(note, tag)) }

  /** A word to whoever is watching. */
  say(text: string, stay = false) { for (const t of this.tabs) this.send(t, { type: 'say', text, stay }) }

  /** Ask the newest tab, on a computer if one is open: a phone has the originals to fetch and little memory to draw in. */
  private ask(m: object, seconds: number): Promise<any> {
    const tab = this.tabs.findLast(t => !this.phones.has(t)) ?? this.tabs.at(-1)
    if (!tab) return Promise.reject(new Error(`Open ${this.address} in Chrome first; the page does the drawing`))
    const id = newID()
    return new Promise((ok, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error('The browser tab did not answer')) }, seconds * 1000)
      this.waiting.set(id, { tab, ok: v => { clearTimeout(timer); ok(v) }, fail: e => { clearTimeout(timer); reject(e) } })
      this.send(tab, { type: 'job', id, ...m })
    })
  }

  answer(id: string, body: Buffer, type: string): boolean {
    const w = this.waiting.get(id)
    if (!w) return false
    this.waiting.delete(id)
    if (!type.startsWith('application/json')) w.ok(body)
    else {
      const j = JSON.parse(body.toString())
      j.error ? w.fail(new Error(j.error)) : w.ok(j)
    }
    return true
  }

  /** The beat of a sound, and how loud each second of it is. */
  listen(path: string, part?: [number, number]): Promise<Heard> {
    const key = newID()
    this.watching.set(key, path)
    return this.ask({ kind: 'listen', url: `/api/watch/${key}`, part }, 120).finally(() => this.watching.delete(key))
  }

  screenshot(doc: Doc, board: Board, times: number[], width: number, o: { sheet?: boolean; colors?: [number, number][] } = {}): Promise<{ images: string[]; warnings: string[]; colors: string[][] }> {
    return this.ask({ kind: 'screenshot', doc, board: board.id, times, width, ...o }, 50)
  }

  critique(path: string, hits: number[], look: { from?: number; to?: number; times?: number[]; grid?: boolean } | null, o: { footage?: boolean; sheets?: string[] } = {}): Promise<{ findings: string; images: { name: string; data: string }[] }> {
    // The page can be sent only a file it has been asked to watch.
    const key = newID()
    this.watching.set(key, path)
    return this.ask({ kind: 'critique', url: `/api/watch/${key}`, hits, look, footage: !!o.footage, sheets: o.sheets ?? ['contact', 'phone', 'cuts', 'moves'], known: look || o.footage ? null : this.made.get(path) ?? null }, 180).finally(() => this.watching.delete(key))
  }

  export(doc: Doc, project: string, board: Board, o: Output = {}): string {
    const format = o.format ?? 'mp4', time = Math.min(o.time ?? board.duration, board.duration)
    if (!FORMATS.includes(format)) throw new Error(`format: one of ${FORMATS.join(', ')}`)
    const job: Job = { id: newID(), done: Promise.resolve() }
    // A moment is part of a picture's name, so that several can be kept.
    const at = format !== 'mp4' && o.time !== undefined && moves(board) ? ` ${time.toFixed(2)}s` : ''
    const name = o.name?.replace(new RegExp(`\\.${format}$`, 'i'), '') || (doc.boards.length > 1 ? `${doc.boards.indexOf(board) + 1} ${board.name}` : project) + at
    job.done = this.ask(format === 'mp4' ? { kind: 'export', doc, board: board.id, asMixed: !!o.asMixed } : { kind: 'picture', doc, board: board.id, format, time, scale: o.scale ?? 1 }, 3600)
      .then(async data => { job.path = await this.store.writeExport(project, name, data, format, !!o.name); if (format === 'mp4') this.made.set(job.path, made(board)) })
      .catch(e => { job.error = e.message })
      .finally(() => { this.exporting.splice(this.exporting.indexOf(project), 1) })
    this.exporting.push(project)
    this.jobs.set(job.id, job)
    return job.id
  }

  /** Each layer as its own picture, named after it, in the file's exports. */
  exportLayers(doc: Doc, project: string, board: Board, ids: string[], o: LayersOut = {}): string {
    const format = o.format ?? 'png', time = Math.min(o.time ?? board.duration, board.duration)
    if (format !== 'png' && format !== 'jpg') throw new Error('format: png or jpg')
    if (o.scale !== undefined && !(o.scale > 0)) throw new Error('scale has to be more than 0')
    if (o.width !== undefined && !(o.width >= 1)) throw new Error('width is in pixels')
    const layers = ids.map(id => {
      const l = board.layers.find(l => l.id === id) ?? board.layers.find(l => l.name === id)
      if (!l) throw new Error(`No layer ${id} on ${board.name}`)
      return l
    })
    if (!layers.length) throw new Error('Choose at least one layer')
    const job: Job = { id: newID(), done: Promise.resolve(), paths: [] }
    job.done = (async () => {
      const notes: string[] = [], taken = new Map<string, number>()
      for (const l of layers) {
        // Two layers with one name would write over each other.
        const n = (taken.get(l.name) ?? 0) + 1, name = n > 1 ? `${l.name} ${n}` : l.name
        taken.set(l.name, n)
        const r = await this.ask({ kind: 'layer', doc, board: board.id, layer: l.id, format, time, scale: o.scale, width: o.width, padding: o.padding }, 600)
        job.paths!.push(await this.store.writeExport(project, name, Buffer.from(r.data, 'base64'), format))
        notes.push(...r.notes)
        if (o.svg && l.type === 'image' && l.media?.toLowerCase().endsWith('.svg') && !(l.cutoutOn && l.cutout))
          job.paths!.push(await this.store.writeExport(project, name, await this.store.mediaBytes(project, l.media), 'svg'))
      }
      job.path = job.paths![0]
      job.said = [`Saved ${job.paths!.length} file${job.paths!.length === 1 ? '' : 's'}:`, ...job.paths!, ...notes].join('\n')
    })().catch(e => { job.error = e.message }).finally(() => { this.exporting.splice(this.exporting.indexOf(project), 1) })
    this.exporting.push(project)
    this.jobs.set(job.id, job)
    return job.id
  }

  /** Take the background out of a picture, or bring back a cut-out already made. */
  cutout(id: string): string {
    const { store } = this, project = store.project, l = store.doc?.boards.flatMap(b => b.layers).find(l => l.id === id || l.name === id)
    if (!l || !project) throw new Error(`No layer ${id}`)
    if (l.type !== 'image' || !l.media) throw new Error('Only a picture can have its background removed. For a video, use a green screen.')
    const media = l.media, layer = l.id, job: Job = { id: newID(), done: Promise.resolve() }
    job.done = (async () => {
      // The first time, the model has to be downloaded.
      if (!await store.hasCutout(project, media)) await store.keepCutout(project, media, await this.ask({ kind: 'cutout', url: `/media/${encodeURIComponent(project)}/${encodeURIComponent(media)}` }, 1800))
      const next = store.project === project ? structuredClone(store.doc) : null, to = next?.boards.flatMap(b => b.layers).find(l => l.id === layer)
      if (!to || to.media !== media) throw new Error('The picture is no longer there')
      to.cutout = store.cutoutOf(media)
      to.cutoutOn = true
      await store.change(next!)
      this.show(`Removed the background of ${to.name}`)
      job.said = `Removed the background of ${to.name}. set cutoutOn: false puts it back.`
    })().catch(e => { job.error = e.message })
    this.jobs.set(job.id, job)
    return job.id
  }

  /** Show some ideas, and hear which the person wants. */
  ideas(doc: Doc, ideas: { name: string; about: string; board: string }[], best?: string): string {
    const job: Job = { id: newID(), done: Promise.resolve() }
    // A person may take all day: the wait ends when they answer or close the tab, not on a clock.
    job.done = this.ask({ kind: 'ideas', doc, ideas, best, job: job.id }, 7 * 24 * 3600).then(a => {
      job.said = a.chosen !== undefined ? `They chose "${a.chosen}". Build that one.`
        : a.instead !== undefined ? `None of these. ${a.instead ? `They said: "${a.instead}". ` : ''}Show three different ones.`
        : 'They put off choosing. Ask them in chat, and do not build anything yet.'
    }).catch(e => { job.error = e.message })
    this.jobs.set(job.id, job)
    return job.id
  }

  /** Work that takes a while, done here on the server, followed like any other job. */
  track(work: () => Promise<string>): string {
    const job: Job = { id: newID(), done: Promise.resolve() }
    job.done = work().then(said => { job.said = said }, e => { job.error = e.message })
    this.jobs.set(job.id, job)
    return job.id
  }

  async wait(id: string, seconds: number): Promise<Job> {
    const job = this.jobs.get(id)
    if (!job) throw new Error(`No job ${id}`)
    // Counted, so the page can tell the person whether their answer reaches an agent at once.
    job.waiting = (job.waiting ?? 0) + 1
    try { await Promise.race([job.done, new Promise(r => setTimeout(r, seconds * 1000))]) } finally { job.waiting-- }
    return job
  }

  /** Whether an agent is waiting on this job right now. */
  heard(id: string) { return (this.jobs.get(id)?.waiting ?? 0) > 0 }
}
