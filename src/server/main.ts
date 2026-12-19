// Usage: npm start -- [workspace folder]

import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, extname, join, resolve, sep } from 'node:path'
import { brotliCompress, constants as zlib, gzip } from 'node:zlib'
import { promisify } from 'node:util'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { applyEdits, board } from '../core/edits.ts'
import { openAddress, pickFolder, reveal } from './desktop.ts'
import { fetchFont, fetched } from './google.ts'
import { refusal } from './guard.ts'
import { isVideo, preview } from './previews.ts'
import { mask } from './model.ts'
import { Page } from './page.ts'
import { Settings, typedFolder } from './settings.ts'
import { Store } from './store.ts'
import { changedSince, RESTART } from './restart.ts'
import { backedUpIn, clouds } from './clouds.ts'
import { notExporting, place, tools } from './tools.ts'
import { imageStatus } from './images.ts'

const port = Number(process.env.PORT ?? 47614)
const address = `http://localhost:${port}`
const here = join(import.meta.dirname, '../..')
const settings = await new Settings().load()
/** A folder given on the command line is for this run only. */
const given = process.argv[2] ? resolve(process.argv[2]) : null
const store = new Store(given ?? settings.now.folder)
const page = new Page(store, address)

// Something to take apart, once: whoever deletes it has had enough of it.
if (!given && !settings.now.welcomed)
  await (async () => {
    const all = join(here, 'examples')
    for (const name of await readdir(all)) if (!name.startsWith('.')) await store.addExample(join(all, name))
    await settings.set({ welcomed: true })
  })().catch(e => console.error(`Could not add the example: ${e.message}`))

await store.openLatest().catch(e => console.error(`Cannot use ${store.root}: ${e.message}`))


// MARK: fonts. Bundled ones, plus any .ttf or .otf in <workspace>/fonts, named by file: "My Font.ttf".

const WEIGHTS = ['400Regular', '500Medium', '700Bold', '800ExtraBold', '900Black']
interface FontFile { family: string; weight: number; path: string; file?: string }
async function fonts(): Promise<FontFile[]> {
  const out: FontFile[] = []
  for (const [family, pkg, prefix] of [['Inter', 'inter', 'Inter'], ['Space Grotesk', 'space-grotesk', 'SpaceGrotesk']] as const)
    for (const w of WEIGHTS) {
      const path = join(here, 'node_modules/@expo-google-fonts', pkg, w, `${prefix}_${w}.ttf`)
      if (await stat(path).catch(() => null)) out.push({ family, weight: parseInt(w), path })
    }
  for (const f of await readdir(join(store.root, 'fonts')).catch(() => []))
    if (/\.(ttf|otf)$/i.test(f)) out.push({ family: basename(f, extname(f)), weight: 400, path: join(store.root, 'fonts', f), file: f })
  return [...out, ...await fetched(store.root)]
}

// MARK: http

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
}

/**
 * The page's own files, squeezed once per build: the drawing engine alone is 7 MB, which a phone
 * on the tailnet would otherwise fetch whole. Keyed by path and when it was built.
 */
const squeezed = new Map<string, { at: number; br: Promise<Buffer>; gz: Promise<Buffer> }>()
const SQUEEZE = new Set(['.html', '.js', '.css', '.wasm', '.svg', '.json', '.ttf', '.otf'])
function squeeze(path: string, at: number) {
  let z = squeezed.get(path)
  if (z?.at !== at) {
    const raw = readFile(path)
    z = { at, br: raw.then(b => promisify(brotliCompress)(b, { params: { [zlib.BROTLI_PARAM_QUALITY]: 6, [zlib.BROTLI_PARAM_SIZE_HINT]: b.length } })), gz: raw.then(b => promisify(gzip)(b, { level: 6 })) }
    squeezed.set(path, z)
  }
  return z
}

/** `versioned`: the link names this version of the file (a font's ?v=), so it may be kept for good. */
async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, under?: string, versioned = false) {
  if (under && !resolve(path).startsWith(resolve(under) + sep)) return sendJSON(res, 404, { error: 'Not found' })
  const s = await stat(path).catch(() => null)
  if (!s?.isFile()) return sendJSON(res, 404, { error: 'Not found' })
  // The build names what it makes by its contents, so a name under assets/ never changes what it holds.
  const forever = versioned || !!under && resolve(path).startsWith(join(resolve(under), 'assets') + sep)
  const tag = `W/"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`
  const head: Record<string, string | number> = { 'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': forever ? 'public, max-age=31536000, immutable' : 'no-cache', etag: tag, 'x-content-type-options': 'nosniff' }
  // An SVG opened on its own is a page and could run script against this server.
  if (extname(path).toLowerCase() === '.svg') head['content-security-policy'] = 'sandbox'
  // Unchanged since the browser last had it: it keeps what it has.
  if (!req.headers.range && req.headers['if-none-match']?.split(/\s*,\s*/).includes(tag)) { res.writeHead(304, head); return res.end() }
  const accepts = String(req.headers['accept-encoding'] ?? '')
  if ((under || versioned) && !req.headers.range && SQUEEZE.has(extname(path).toLowerCase()) && /\b(br|gzip)\b/.test(accepts)) {
    const br = /\bbr\b/.test(accepts), z = squeeze(path, s.mtimeMs), body = await (br ? z.br : z.gz)
    delete head['accept-ranges']
    res.writeHead(200, { ...head, 'content-encoding': br ? 'br' : 'gzip', vary: 'accept-encoding', 'content-length': body.length })
    return res.end(req.method === 'HEAD' ? undefined : body)
  }
  // Clips are read in ranges rather than downloaded whole.
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  const from = m ? Number(m[1]) : 0, to = m?.[2] ? Math.min(Number(m[2]), s.size - 1) : s.size - 1
  if (m && (from >= s.size || from > to)) { res.writeHead(416, { 'content-range': `bytes */${s.size}` }); return res.end() }
  if (m) head['content-range'] = `bytes ${from}-${to}/${s.size}`
  res.writeHead(m ? 206 : 200, { ...head, 'content-length': to - from + 1 })
  if (s.size === 0 || req.method === 'HEAD') return res.end()
  createReadStream(path, { start: from, end: to }).on('error', () => res.destroy()).pipe(res)
}
function sendJSON(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
async function body(req: IncomingMessage, limit = 2 ** 30) {
  const parts: Buffer[] = []
  let size = 0
  for await (const p of req) { size += p.length; if (size > limit) throw new Error('Too large'); parts.push(p) }
  return Buffer.concat(parts)
}

// MARK: files and settings

async function manage(m: any): Promise<object | void> {
  const { name } = m
  if (['rename', 'trash'].includes(m.do)) notExporting(page, name)
  if (m.do === 'rename') { const to = await store.rename(name, m.to); page.show(); return { name: to } }
  if (m.do === 'duplicate') return { name: await store.duplicate(name) }
  if (m.do === 'trash') { await store.trash(name); page.show(); return }
  if (m.do === 'cleanUp') return store.cleanUp(name)
  if (m.do === 'thumbnail') { await store.read(name); return writeFile(join(store.dir(name), 'thumbnail.jpg'), Buffer.from(m.data, 'base64')) }
  if (m.do === 'reveal') return reveal(m.export ? store.exportPath(name, m.export) : name ? store.dir(name) : store.root)
  if (m.do === 'trashExport') return store.trashExport(name, m.export)
  if (m.do === 'trashFont') return store.trashFont(m.font)
  if (m.do === 'move') { notExporting(page, name); const to = await store.moveFile(name, m.project || null); page.show(); return { name: to } }
  if (m.do === 'newProject') return { name: await store.newProject(m.project) }
  if (m.do === 'renameProject') { const to = await store.renameProject(m.project, m.to); page.show(); return { name: to } }
  if (m.do === 'trashProject') return store.trashProject(m.project)
  if (m.do === 'revealProject') return reveal(store.dir(m.project))
  throw new Error('Unknown request')
}

let agentAt = 0
const started = Date.now(), restartable = !!process.env.MSW_RESTARTABLE
const shown = async (fresh = false) => {
  const places = await clouds()
  // The key itself never goes back to the page: only whether there is one, and its last four.
  const { openaiKey: _, ...now } = settings.now
  return { ...now, pictures: await imageStatus(settings, fresh), folder: store.root, fixed: !!given, agentAt, started, restartable, updated: await changedSince(here, started), places, backedUp: backedUpIn(store.root, places)?.name ?? null }
}

/** Saves what is being saved, lets go of the port, and leaves for the launcher to start the server again. */
async function restart() {
  if (!restartable) throw new Error('Started without npm start, so it has to be restarted from the terminal')
  notExporting(page)
  await store.settle()
  setTimeout(() => {
    server.close(() => process.exit(RESTART))
    // The page's event stream would hold the port open.
    server.closeAllConnections()
  }, 100)
}
async function change(m: any) {
  if (typeof m.moveTo === 'string') {
    if (given) throw new Error('The folder was given when the app was started')
    // Only to a cloud folder this computer has: the one place this moves files to.
    const place = (await clouds()).find(p => p.path === m.moveTo)
    if (!place) throw new Error('That is not a cloud folder on this computer')
    notExporting(page)
    m.folder = await store.relocate(place.path)
    page.show()
  } else if (typeof m.folder === 'string') {
    if (given) throw new Error('The folder was given when the app was started')
    notExporting(page)
    m.folder = typedFolder(m.folder)
    if (m.folder !== store.root) { await store.use(m.folder); page.show() }
  }
  if (typeof m.openaiKey === 'string') {
    m.openaiKey = m.openaiKey.trim()
    if (m.openaiKey && !/^sk-[\w-]{20,}$/.test(m.openaiKey)) throw new Error('That is not an OpenAI API key: they start with sk-')
  }
  await settings.set(m)
}

const json = async (req: IncomingMessage) => JSON.parse((await body(req)).toString())

async function handle(req: IncomingMessage, res: ServerResponse) {
  const no = refusal(req, port)
  if (no) return sendJSON(res, 403, { error: no })
  const raw = new URL(req.url!, address).pathname, path = decodeURIComponent(raw)
  // Decoded one by one, since a file in a project is named "Project/File" and arrives as one part with its slash encoded.
  const parts = raw.split('/').map(decodeURIComponent)
  const post = req.method === 'POST'

  if (path === '/mcp') {
    if (!post) return sendJSON(res, 405, { error: 'POST only' })
    if (!settings.now.agents) return sendJSON(res, 403, { error: 'Agents are turned off in Media Stitch Web, under Settings' })
    agentAt = Date.now()
    // Stateless: the files are the state.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const mcp = tools(store, page, settings)
    res.on('close', () => { transport.close(); mcp.close() })
    await mcp.connect(transport as any)
    return transport.handleRequest(req, res)
  }
  if (path === '/api/events') return page.join(res, new URL(req.url!, address).searchParams.has('phone'))
  // Each link names the version of the file, so the browser can keep it for good and never has to ask again.
  if (path === '/api/fonts' && !post) return sendJSON(res, 200, await Promise.all((await fonts()).map(async f => {
    const s = await stat(f.path).catch(() => null)
    return { family: f.family, weight: f.weight, file: f.file, url: `/fonts/${encodeURIComponent(f.family)}/${f.weight}?v=${s ? `${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}` : 0}` }
  })))
  if ((path === '/api/undo' || path === '/api/redo') && post) {
    const redo = path === '/api/redo'
    if (await (redo ? store.redo() : store.undo())) page.show(redo ? 'Redone' : 'Undone')
    return sendJSON(res, 200, {})
  }
  if (path === '/api/edits' && post) {
    const { edits, project, tag } = await json(req)
    if (!store.doc || project !== store.project) return sendJSON(res, 409, { error: 'Another file is open now' })
    const r = applyEdits(store.doc, edits)
    if (r.outcomes.some(o => o.ok)) { const saved = store.change(r.doc); page.show(undefined, tag); await saved }
    return sendJSON(res, 200, { rev: store.rev, outcomes: r.outcomes })
  }
  if (path === '/api/paste' && post) {
    const { to, board: on, clip } = await json(req)
    if (!store.doc || to !== store.project) return sendJSON(res, 409, { error: 'Another file is open now' })
    const layers: any[] = (clip.kind === 'board' ? clip.board?.layers : clip.layers) ?? []
    await store.borrow(clip.project, layers.flatMap(l => [l?.media, l?.cutout].filter(m => typeof m === 'string')))
    if (to !== store.project) return sendJSON(res, 409, { error: 'Another file is open now' })
    const r = applyEdits(store.doc, [clip.kind === 'board' ? { op: 'pasteBoard', board: on, data: clip.board } : { op: 'paste', board: on, layers }]), [o] = r.outcomes
    if (!o?.ok) return sendJSON(res, 400, { error: o?.message.replace(/^\d+: /, '') })
    const saved = store.change(r.doc)
    page.show()
    await saved
    return sendJSON(res, 200, { rev: store.rev, ids: o.ids })
  }
  if (path === '/api/files') return sendJSON(res, 200, await store.list())
  const q = new URL(req.url!, address).searchParams
  if (path === '/api/browse') return sendJSON(res, 200, { folder: store.root, open: store.project, files: await store.details(), projects: await store.projects() })
  if (path === '/api/doc') return sendJSON(res, 200, await store.read(q.get('name') ?? ''))
  if (path === '/api/manage' && post) return sendJSON(res, 200, await manage(await json(req)) ?? {})
  if (path === '/api/settings') { if (post) await change(await json(req)); return sendJSON(res, 200, await shown(new URL(req.url!, address).searchParams.has('fresh'))) }
  if (path === '/api/restart' && post) { await restart(); return sendJSON(res, 200, {}) }
  if (path === '/api/pick' && post) return sendJSON(res, 200, { folder: await pickFolder() })
  if (path === '/api/google' && post) { await fetchFont(store.root, (await json(req)).family); return sendJSON(res, 200, {}) }
  if (path === '/api/fonts' && post) { await store.addFont(basename(q.get('name') ?? ''), await body(req, 2 ** 26)); return sendJSON(res, 200, {}) }
  if ((path === '/api/open' || path === '/api/new') && post) {
    const { name, preset } = await json(req)
    await (path === '/api/new' ? store.create(name, preset ?? settings.now.preset, settings.now.duration) : store.open(name))
    page.show()
    return sendJSON(res, 200, {})
  }
  if (path === '/api/import' && post) {
    const dir = await mkdtemp(join(tmpdir(), 'media-stitch-'))
    try {
      const file = join(dir, basename(q.get('name') ?? 'file'))
      await writeFile(file, await body(req, 2 ** 31 - 1))
      const at = q.get('x') ? { center: [Number(q.get('x')), Number(q.get('y'))] } : {}
      const { l } = await place(store, page, file, { board: q.get('board') ?? undefined, props: { ...at, start: Number(q.get('start') ?? 0) } })
      return sendJSON(res, 200, { id: l.id })
    } finally { await rm(dir, { recursive: true, force: true }) }
  }
  if (path === '/api/export' && post) {
    if (!store.doc) return sendJSON(res, 400, { error: 'No file is open' })
    const m = await json(req)
    if (Array.isArray(m.layers)) {
      const j = await page.wait(page.exportLayers(store.doc, store.project!, board(store.doc, m.board), m.layers.map(String), { format: m.format, time: m.time, scale: m.scale, width: m.width, padding: m.padding, svg: !!m.svg }), 3600)
      return sendJSON(res, 200, { path: j.path, paths: j.paths, said: j.said, error: j.error })
    }
    const j = await page.wait(page.export(store.doc, store.project!, board(store.doc, m.board), { format: m.format, time: m.time }), 3600)
    return sendJSON(res, 200, { path: j.path, error: j.error })
  }
  if (path === '/api/cutout' && post) {
    const j = await page.wait(page.cutout(String((await json(req)).layer)), 3600)
    return sendJSON(res, 200, { error: j.error })
  }
  if (path === '/api/mask' && post) {
    const found = await mask(join(settings.home, 'background-remover'), await body(req, 2 ** 23), s => page.say(s, true))
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    return res.end(found)
  }
  if (path.startsWith('/api/result/') && post)
    return sendJSON(res, page.answer(path.slice(12), await body(req), req.headers['content-type'] ?? '') ? 200 : 404, {})
  if (path.startsWith('/api/waiting/')) return sendJSON(res, 200, { waiting: page.heard(path.slice(13)) })
  if (path.startsWith('/api/watch/')) return sendFile(req, res, page.watching.get(path.slice(11)) ?? '')
  if (path.startsWith('/fonts/')) {
    const [, , family, weight] = path.split('/')
    return sendFile(req, res, (await fonts()).find(f => f.family === family && f.weight === Number(weight))?.path ?? '', undefined, q.has('v'))
  }
  if (path.startsWith('/media/')) {
    const [, , project = '', file = ''] = parts
    const dir = join(store.dir(project), 'media')
    // A phone asks for a light copy of a video; anything else, or no ffmpeg, is the original.
    const light = q.has('preview') && isVideo(file) && resolve(join(dir, file)).startsWith(resolve(dir) + sep) ? await preview(join(dir, file)) : null
    if (light) return sendFile(req, res, light)
    return sendFile(req, res, join(dir, file), dir)
  }
  if (path.startsWith('/thumbnails/')) return sendFile(req, res, join(store.dir(parts[2] ?? ''), 'thumbnail.jpg'))
  if (path.startsWith('/exports/')) {
    const [, , project = '', file = ''] = parts
    return sendFile(req, res, store.exportPath(project, file))
  }
  const dist = join(here, 'dist')
  return sendFile(req, res, join(dist, path === '/' ? 'index.html' : path), dist)
}

const server = createServer((req, res) => {
  handle(req, res).catch(e => { if (!res.headersSent) sendJSON(res, 500, { error: e.message }); else res.destroy() })
})
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Is Media Stitch Web already running? PORT=… picks another.` : e.message)
  process.exit(1)
})
server.listen(port, '127.0.0.1', () => {
  console.log(`Media Stitch Web   ${address}\nFiles              ${store.root}\nConnect an agent   claude mcp add --transport http media-stitch-web ${address}/mcp`)
  if (!process.env.NO_OPEN) openAddress(address)
})
