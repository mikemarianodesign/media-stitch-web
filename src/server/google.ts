// Fetching a Google font, once, into <workspace>/fonts/Google Fonts/<family>/<weight>.ttf.

import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { google } from '../core/google.ts'
import { move } from './move.ts'

export const FOLDER = 'Google Fonts'
const coming = new Map<string, Promise<void>>()

export function fetchFont(root: string, family: string): Promise<void> {
  const f = google.get(family)
  if (!f) return Promise.reject(new Error(`"${family}" is not on Google Fonts`))
  const top = join(root, 'fonts', FOLDER), dir = join(top, family)
  let p = coming.get(dir)
  if (!p) {
    p = (async () => {
      if ((await readdir(dir).catch(() => [])).some(n => n.endsWith('.ttf'))) return
      // Chinese, Japanese and Korean weights are many megabytes each, so only two.
      const weights = f.big && f.weights.length > 2 ? f.weights.filter(w => w === 400 || w === 700) : f.weights
      await mkdir(top, { recursive: true })
      // Whole, or not at all.
      const part = await mkdtemp(join(top, '.part-'))
      try {
        const ws = weights.length ? weights : f.weights
        // An icon font is one of Google's variable ones, asked for at each weight, filled or not, at its 24 pt optical size.
        const query = f.icons ? `${encodeURIComponent(f.icons.family)}:opsz,wght,FILL,GRAD@${ws.map(w => `24,${w},${f.icons!.fill},0`).join(';')}` : `${encodeURIComponent(family)}:wght@${ws.join(';')}`
        const css = await get(`https://fonts.googleapis.com/css2?family=${query}`).then(r => r.text())
        const files = faces(css)
        if (!files.length) throw new Error('nothing to download')
        await Promise.all(files.map(async ({ weight, url }) => writeFile(join(part, `${weight}.ttf`), new Uint8Array(await (await get(url)).arrayBuffer()))))
        await rm(dir, { recursive: true, force: true })
        await move(part, dir)
      } catch (e) {
        await rm(part, { recursive: true, force: true })
        throw new Error(`Could not get ${family} from Google Fonts. Check your internet connection. (${(e as Error).message})`)
      }
    })().finally(() => coming.delete(dir))
    coming.set(dir, p)
  }
  return p
}
async function get(url: string) {
  // Google sends plain .ttf to anything it does not know to be a browser.
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'user-agent': 'node' } })
  if (!r.ok) throw new Error(`error ${r.status}`)
  return r
}
export function faces(css: string): { weight: number; url: string }[] {
  return [...css.matchAll(/font-weight:\s*(\d+);[^}]*?url\((https:\/\/fonts\.gstatic\.com\/[^)\s]+\.ttf)\)/g)].map(m => ({ weight: Number(m[1]), url: m[2]! }))
}

/** What has been fetched so far. */
export async function fetched(root: string): Promise<{ family: string; weight: number; path: string }[]> {
  const top = join(root, 'fonts', FOLDER)
  return (await Promise.all((await readdir(top).catch(() => [])).filter(d => google.has(d)).map(async d =>
    (await readdir(join(top, d)).catch(() => [])).filter(n => /^\d+\.ttf$/.test(n)).map(n => ({ family: d, weight: parseInt(n), path: join(top, d, n) }))))).flat()
}
