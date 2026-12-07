// Usage: npm start -- [workspace folder]

import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { basename, extname, join, resolve, sep } from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { board } from '../core/edits.ts'
import { refusal } from './guard.ts'
import { Page } from './page.ts'
import { Store } from './store.ts'
import { tools } from './tools.ts'

const port = Number(process.env.PORT ?? 47614)
const address = `http://localhost:${port}`
const here = join(import.meta.dirname, '../..')
const store = new Store(resolve(process.argv[2] ?? join(homedir(), 'Media Stitch Web')))
const page = new Page(store, address)

const last = (await store.list())[0]
if (last) await store.open(last.name).catch(e => console.error(`Could not open ${last.name}: ${e.message}`))

// MARK: fonts. Bundled ones, plus any .ttf or .otf in <workspace>/fonts, named by file: "My Font.ttf".

const WEIGHTS = ['400Regular', '500Medium', '700Bold', '800ExtraBold', '900Black']
async function fonts() {
  const out: { family: string; path: string }[] = []
  for (const [family, pkg, prefix] of [['Inter', 'inter', 'Inter'], ['Space Grotesk', 'space-grotesk', 'SpaceGrotesk']] as const)
    for (const w of WEIGHTS) {
      const path = join(here, 'node_modules/@expo-google-fonts', pkg, w, `${prefix}_${w}.ttf`)
      if (await stat(path).catch(() => null)) out.push({ family, path })
    }
  for (const f of await readdir(join(store.root, 'fonts')).catch(() => []))
    if (/\.(ttf|otf)$/i.test(f)) out.push({ family: basename(f, extname(f)), path: join(store.root, 'fonts', f) })
  return out
}

// MARK: http

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
}

async function sendFile(req: IncomingMessage, res: ServerResponse, path: string, under?: string) {
  if (under && !resolve(path).startsWith(resolve(under) + sep)) return sendJSON(res, 404, { error: 'Not found' })
  const s = await stat(path).catch(() => null)
  if (!s?.isFile()) return sendJSON(res, 404, { error: 'Not found' })
  const head: Record<string, string | number> = { 'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }
  // An SVG opened on its own is a page and could run script against this server.
  if (extname(path).toLowerCase() === '.svg') head['content-security-policy'] = 'sandbox'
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

async function handle(req: IncomingMessage, res: ServerResponse) {
  const no = refusal(req, port)
  if (no) return sendJSON(res, 403, { error: no })
  const path = decodeURIComponent(new URL(req.url!, address).pathname)
  const post = req.method === 'POST'

  if (path === '/mcp') {
    if (!post) return sendJSON(res, 405, { error: 'POST only' })
    // Stateless: the files are the state.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const mcp = tools(store, page)
    res.on('close', () => { transport.close(); mcp.close() })
    await mcp.connect(transport as any)
    return transport.handleRequest(req, res)
  }
  if (path === '/api/events') return page.join(res)
  if (path === '/api/fonts') return sendJSON(res, 200, (await fonts()).map((f, i) => ({ family: f.family, url: `/fonts/${i}` })))
  if (path === '/api/undo' && post) {
    if (await store.undo()) page.show('Undone')
    return sendJSON(res, 200, {})
  }
  if (path === '/api/export' && post) {
    if (!store.doc) return sendJSON(res, 400, { error: 'No file is open' })
    const j = await page.wait(page.export(store.doc, store.project!, board(store.doc, JSON.parse((await body(req)).toString()).board)), 3600)
    return sendJSON(res, 200, { path: j.path, error: j.error })
  }
  if (path.startsWith('/api/result/') && post)
    return sendJSON(res, page.answer(path.slice(12), await body(req), req.headers['content-type'] ?? '') ? 200 : 404, {})
  if (path.startsWith('/fonts/')) return sendFile(req, res, (await fonts())[Number(path.slice(7))]?.path ?? '')
  if (path.startsWith('/media/')) {
    const [, , project = '', file = ''] = path.split('/')
    const dir = join(store.dir(project), 'media')
    return sendFile(req, res, join(dir, file), dir)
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
  if (process.env.NO_OPEN) return
  const [cmd, ...args] = process.platform === 'darwin' ? ['open', address] : process.platform === 'win32' ? ['cmd', '/c', 'start', address] : ['xdg-open', address]
  spawn(cmd!, args, { stdio: 'ignore' }).on('error', () => {})
})
