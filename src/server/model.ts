// Finding what a photo is of, with BiRefNet lite (MIT). The model and what runs it are big, so they are fetched
// the first time a background is removed; and it is hungry, so each photo is a process of its own, which then ends.

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { finished } from 'node:stream/promises'
import { move } from './move.ts'

/** One exact file, and nothing else is run. */
const FROM = 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx'
const HASH = 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402', SIZE = 114538221

const ENGINE = 'onnxruntime-node@1.31.1'

let coming: Promise<string> | null = null
function model(dir: string, progress: (f: number) => void): Promise<string> {
  const path = join(dir, 'birefnet-lite.onnx')
  return coming ??= (async () => {
    if ((await stat(path).catch(() => null))?.size === SIZE) return path
    await mkdir(dirname(path), { recursive: true })
    const part = path + '.part', out = createWriteStream(part), hash = createHash('sha256')
    const closed = finished(out)
    closed.catch(() => {})
    try {
      const r = await fetch(FROM)
      if (!r.ok || !r.body) throw new Error(`${r.status}`)
      let got = 0
      for await (const bytes of r.body) {
        hash.update(bytes)
        if (!out.write(bytes)) await Promise.race([once(out, 'drain'), closed])
        progress((got += bytes.length) / SIZE)
      }
      out.end()
      await closed
      if (hash.digest('hex') !== HASH) throw new Error('it arrived damaged')
      // Whole, or not at all.
      await move(part, path)
      return path
    } catch (e) {
      out.destroy()
      await rm(part, { force: true })
      throw new Error(`Could not download what removes backgrounds. Check your internet connection. (${(e as Error).message})`)
    }
  })().finally(() => { coming = null })
}

let installing: Promise<string> | null = null
function engine(dir: string): Promise<string> {
  const home = join(dir, ENGINE.replace('@', '-')), done = join(home, 'ready')
  return installing ??= (async () => {
    if (await stat(done).catch(() => null)) return home
    try {
      await rm(home, { recursive: true, force: true })
      await mkdir(home, { recursive: true })
      await writeFile(join(home, 'package.json'), '{"private":true}')
      // Its install script only fetches what a graphics card would want.
      const npm = process.platform === 'win32'
      await promisify(execFile)(npm ? 'npm.cmd' : 'npm', ['install', ENGINE, '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: home, shell: npm, maxBuffer: 2 ** 24 })
      await writeFile(done, '')
      return home
    } catch (e) { throw new Error(`Could not download what removes backgrounds. Check your internet connection. (${(e as Error).message.trim().split('\n').at(-1)})`) }
  })().finally(() => { installing = null })
}

/** How much each dot of a photo is of what the photo is of. Both are 1024 dots square: three bytes a dot in, one out. */
export const SIDE = 1024
/** One at a time: each takes about 5 GB of memory while it runs. */
let last: Promise<unknown> = Promise.resolve()
export function mask(dir: string, photo: Buffer, say: (s: string) => void): Promise<Buffer> {
  const mine = last.then(() => find(dir, photo, say))
  last = mine.catch(() => {})
  return mine
}
async function find(dir: string, photo: Buffer, say: (s: string) => void): Promise<Buffer> {
  if (photo.length !== SIDE * SIDE * 3) throw new Error('That is not a photo')
  let said = -1
  const file = await model(dir, f => { const n = Math.floor(f * 100); if (n !== said) say(`Downloading the background remover, just this once: ${said = n}%`) })
  if (said >= 0) say('Setting up the background remover…')
  const home = await engine(dir)
  say('Removing the background…')
  const child = spawn(process.execPath, [join(import.meta.dirname, 'cutter.mjs'), home, file], { stdio: ['pipe', 'pipe', 'pipe'] })
  const parts: Buffer[] = []
  let wrong = ''
  child.stdout.on('data', d => parts.push(d))
  child.stderr.on('data', d => { wrong = (wrong + d).slice(-4000) })
  child.stdin.on('error', () => {})
  child.stdin.end(photo)
  const [code] = await once(child, 'close'), out = Buffer.concat(parts)
  if (code !== 0 || out.length !== SIDE * SIDE) { console.error(wrong); throw new Error(code === null ? 'The computer ran out of memory removing the background' : 'Could not remove the background') }
  return out
}
