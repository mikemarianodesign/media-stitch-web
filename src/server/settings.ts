// What the person has chosen, for every file. Kept outside the files folder, since one of the choices is where that is.

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, normalize } from 'node:path'
import { PRESETS } from '../core/model.ts'
import { move } from './move.ts'

export interface Choices { folder: string; agents: boolean; preset: string; duration: number; welcomed: boolean; images: 'auto' | 'chatgpt' | 'openai' | 'off'; openaiKey: string }

export class Settings {
  now: Choices = { folder: join(homedir(), 'Media Stitch Web'), agents: true, preset: '9:16', duration: 5, welcomed: false, images: 'auto', openaiKey: '' }
  private path: string
  constructor(path = process.env.MEDIA_STITCH_SETTINGS ?? join(homedir(), '.config', 'media-stitch-web', 'settings.json')) { this.path = path }

  get home() { return dirname(this.path) }

  async load() {
    const raw = await readFile(this.path, 'utf8').then(JSON.parse).catch(() => ({}))
    this.now = { ...this.now, ...clean(raw) }
    return this
  }
  async set(raw: any) {
    this.now = { ...this.now, ...clean(raw) }
    await mkdir(dirname(this.path), { recursive: true })
    // It may hold an API key: readable by this person only.
    await writeFile(this.path + '.tmp', JSON.stringify(this.now, null, 2) + '\n', { mode: 0o600 })
    await move(this.path + '.tmp', this.path)
  }
}

/** Only what makes sense: the file can be edited by hand. */
function clean(raw: any): Partial<Choices> {
  const out: Partial<Choices> = {}
  if (typeof raw?.folder === 'string' && isAbsolute(raw.folder)) out.folder = raw.folder
  if (typeof raw?.agents === 'boolean') out.agents = raw.agents
  if (typeof raw?.welcomed === 'boolean') out.welcomed = raw.welcomed
  if (raw?.preset in PRESETS) out.preset = raw.preset
  if (['auto', 'chatgpt', 'openai', 'off'].includes(raw?.images)) out.images = raw.images
  if (typeof raw?.openaiKey === 'string' && (raw.openaiKey === '' || /^sk-[\w-]{20,}$/.test(raw.openaiKey.trim()))) out.openaiKey = raw.openaiKey.trim()
  if (Number.isFinite(raw?.duration)) out.duration = Math.min(Math.max(raw.duration, 1), 300)
  return out
}

/** A folder as someone types it: "~/Videos". */
export function typedFolder(s: string): string {
  const path = s.trim().replace(/^~(?=$|[/\\])/, homedir())
  if (!isAbsolute(path)) throw new Error('Give the whole path, such as ~/Documents/Videos')
  return normalize(path).replace(/(?<=[^:])[/\\]+$/, '')
}
