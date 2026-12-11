// Pictures made from a description, for the shots there is no real art for (a product photo, a backdrop).
// Two places can make them: ChatGPT, through the Codex app and the person's own ChatGPT sign-in; or the
// OpenAI API, with a key they paste into Settings. Neither is required: without one, asking says what to set up.

import { spawn } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { existsSync } from 'node:fs'
import type { Settings } from './settings.ts'

export const SOURCES = { auto: 'Whichever is set up', chatgpt: 'ChatGPT', openai: 'OpenAI API key', off: 'Off' } as const
export type Source = keyof typeof SOURCES
export const SHAPES = { square: [1024, 1024], portrait: [1024, 1536], landscape: [1536, 1024] } as const
export type Shape = keyof typeof SHAPES

/** Said after every description: generated art is for one product's ad, never somebody else's. */
const CLEAN = 'Wholly original and unbranded: no logos, no brand names, no text, no letters, no numbers, no watermark anywhere'

export interface ImageStatus {
  chatgpt: { ready: boolean; note: string }
  openai: { ready: boolean; note: string }
  /** What a picture asked for now would be made with, or why none can be. */
  using: 'chatgpt' | 'openai' | null
  why: string
}

const WIN = process.platform === 'win32'
/** Where Codex is usually installed, should the server have been started without them on its PATH. */
const PATH = [process.env.PATH ?? '', ...(WIN ? [] : ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local/bin')])].join(delimiter)

/** On Windows, npm installs Codex as a codex.cmd shim, which Node will not start without a shell (and a shell would
 *  re-read the prompt as commands). So its script is run with Node instead. A codex.exe is started as it is. */
function codexCommand(): [string, string[]] {
  if (!WIN) return ['codex', []]
  for (const dir of PATH.split(delimiter)) {
    if (!dir || !existsSync(join(dir, 'codex.cmd'))) continue
    const script = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    if (existsSync(script)) return [process.execPath, [script]]
  }
  return ['codex', []]
}

/** Stops it and whatever it started: codex-retry is a script that runs codex, which would otherwise keep going. */
function stop(p: ReturnType<typeof spawn>) {
  if (p.pid === undefined || p.exitCode !== null) return
  if (WIN) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
  else try { process.kill(-p.pid, 'SIGTERM') } catch { p.kill('SIGTERM') }
}

const run = (cmd: string, args: string[], o: { cwd?: string; seconds: number }) => new Promise<{ code: number | null; out: string }>(done => {
  let out = ''
  // In a process group of its own, so the timeout can stop all of it.
  const p = spawn(cmd, args, { cwd: o.cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: !WIN, env: { ...process.env, PATH } })
  const timer = setTimeout(() => stop(p), o.seconds * 1000)
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
  p.on('error', e => { clearTimeout(timer); done({ code: null, out: e.message }) })
  p.on('close', code => { clearTimeout(timer); done({ code, out }) })
})

/** Codex, and whether it is signed in to ChatGPT. Asked at most once a minute: it starts a process. */
let codexSeen: { at: number; ready: boolean; note: string } | null = null
async function codex(fresh = false) {
  if (!fresh && codexSeen && Date.now() - codexSeen.at < 60_000) return codexSeen
  const [cmd, pre] = codexCommand(), r = await run(cmd, [...pre, 'login', 'status'], { seconds: 15 })
  const ready = r.code === 0 && /chatgpt/i.test(r.out)
  const note = r.code === null ? 'Codex is not installed. Install it (npm install -g @openai/codex), then run codex login and sign in with ChatGPT.'
    : ready ? 'Signed in to ChatGPT through Codex. Pictures count against your ChatGPT plan\'s image limit.'
    : /api key/i.test(r.out) ? 'Codex is signed in with an API key, not ChatGPT. Run codex login and choose Sign in with ChatGPT, or paste the key below instead.'
    : 'Codex is installed but not signed in. Run codex login in a terminal and sign in with ChatGPT.'
  return (codexSeen = { at: Date.now(), ready, note })
}

const key = (s: Settings) => s.now.openaiKey || process.env.OPENAI_API_KEY || ''

export async function imageStatus(s: Settings, fresh = false): Promise<ImageStatus> {
  const c = await codex(fresh), k = key(s)
  const openai = { ready: !!k, note: k ? `Key ending ${k.slice(-4)}${s.now.openaiKey ? '' : ', from OPENAI_API_KEY'}. Each picture is billed to it: about 1¢ a draft, and up to about 25¢ a finished one (more for portrait and landscape than square).` : 'No key. Make one at platform.openai.com › API keys and paste it here.' }
  const chatgpt = { ready: c.ready, note: c.note }
  const want = s.now.images
  if (want === 'off') return { chatgpt, openai, using: null, why: 'Making pictures is turned off in Media Stitch Web, under Settings › Pictures.' }
  if (want === 'chatgpt') return { chatgpt, openai, using: c.ready ? 'chatgpt' : null, why: c.ready ? '' : `Settings › Pictures is set to ChatGPT, and ${c.note[0]!.toLowerCase()}${c.note.slice(1)}` }
  if (want === 'openai') return { chatgpt, openai, using: k ? 'openai' : null, why: k ? '' : 'Settings › Pictures is set to an OpenAI API key, and none has been added.' }
  const using = c.ready ? 'chatgpt' : k ? 'openai' : null
  return { chatgpt, openai, using, why: using ? '' : 'Nothing is set up to make pictures. In Media Stitch Web, Settings › Pictures: sign in to ChatGPT through Codex, or add an OpenAI API key.' }
}

export interface Asked { prompt: string; shape?: Shape; draft?: boolean; text?: boolean }

/** Make one picture. The PNG's bytes, and what made it. */
export async function makeImage(s: Settings, a: Asked): Promise<{ png: Buffer; by: 'chatgpt' | 'openai' }> {
  const st = await imageStatus(s)
  if (!st.using) throw new Error(st.why)
  const shape = a.shape ?? 'square', [w, h] = SHAPES[shape]
  const prompt = `${a.prompt.trim().replace(/\.?$/, '.')} ${a.text ? 'Wholly original: no logos, brand names or watermark; only the lettering asked for' : CLEAN}. ${shape[0]!.toUpperCase()}${shape.slice(1)}, ${w}x${h}.`
  return st.using === 'openai' ? { png: await viaAPI(key(s), prompt, `${w}x${h}`, !!a.draft), by: 'openai' } : { png: await viaChatGPT(prompt), by: 'chatgpt' }
}

async function viaAPI(k: string, prompt: string, size: string, draft: boolean): Promise<Buffer> {
  const r = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.MSW_IMAGE_MODEL || 'gpt-image-1', prompt, size, quality: draft ? 'low' : 'high', n: 1 }),
    signal: AbortSignal.timeout(300_000),
  })
  const j: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(r.status === 401 ? 'OpenAI turned the key down. Check it in Settings › Pictures.' : `OpenAI said: ${j?.error?.message ?? r.statusText}`)
  const b64 = j?.data?.[0]?.b64_json
  if (!b64) throw new Error('OpenAI sent back no picture')
  return Buffer.from(b64, 'base64')
}

/** ChatGPT's image tool, run by Codex in a folder of its own, from which the picture is collected. */
async function viaChatGPT(prompt: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'media-stitch-image-'))
  try {
    // codex-retry, where it is installed, tries other models when the default one is busy.
    const retry = join(homedir(), '.local/bin/codex-retry')
    const [cmd, pre] = !WIN && await stat(retry).then(() => true, () => false) ? [retry, []] : codexCommand()
    const r = await run(cmd, [...pre, 'exec', '--skip-git-repo-check', '--ephemeral', '-s', 'workspace-write', '--', `Use $imagegen to generate ONE image: ${prompt} Copy the PNG into the current directory as picture.png`], { cwd: dir, seconds: 600 })
    const png = (await readdir(dir)).find(f => f === 'picture.png') ?? (await readdir(dir)).find(f => f.toLowerCase().endsWith('.png'))
    if (png) return await readFile(join(dir, png))
    if (/too many requests|429|usage limit|rate limit/i.test(r.out)) throw new Error('ChatGPT is busy or its image limit was reached. Try again in a few minutes, or add an OpenAI API key in Settings › Pictures.')
    if (/not logged in|not signed in|please (run )?`?codex login|log in again|session (has )?expired/i.test(r.out)) { codexSeen = null; throw new Error('Codex is no longer signed in to ChatGPT. Run codex login in a terminal.') }
    throw new Error(`ChatGPT made no picture: ${r.out.trim().split('\n').slice(-3).join(' ').slice(0, 300) || 'no reason given'}`)
  } finally { await rm(dir, { recursive: true, force: true }) }
}
