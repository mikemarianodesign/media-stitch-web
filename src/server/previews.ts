// Light copies of videos for a phone on the tailnet. An iPhone screen recording runs about 19 Mbit/s
// (87 MB for 37 s), and the editor reads clips by range from wherever the playhead goes, so a phone
// pulled hundreds of megabytes to scrub one. The copy is 540 points wide at a low bitrate, with the
// same frames at the same times and the sound kept, made once and kept outside the files folder
// (which may be in iCloud). Exports never use it: they are drawn from the originals.

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, extname, join } from 'node:path'

const VIDEO = new Set(['.mp4', '.m4v', '.mov', '.webm'])
const DIR = join(homedir(), 'Library', 'Caches', 'media-stitch-web', 'previews')
const PATH = [process.env.PATH ?? '', '/opt/homebrew/bin', '/usr/local/bin'].join(delimiter)
const making = new Map<string, Promise<string | null>>()

export const isVideo = (file: string) => VIDEO.has(extname(file).toLowerCase())

/** The light copy of a video, made if need be; null if it cannot be (no ffmpeg), when the original will do. */
export async function preview(path: string): Promise<string | null> {
  const s = await stat(path).catch(() => null)
  if (!s?.isFile()) return null
  const key = createHash('sha1').update(`${path}\0${s.size}\0${s.mtimeMs}`).digest('hex').slice(0, 20)
  const out = join(DIR, `${key}.mp4`)
  if (await stat(out).then(o => o.size > 0, () => false)) return out
  let p = making.get(out)
  if (!p) {
    p = make(path, out).finally(() => making.delete(out))
    making.set(out, p)
  }
  return p
}

async function make(from: string, out: string): Promise<string | null> {
  await mkdir(DIR, { recursive: true })
  const part = `${out}.part.mp4`
  const args = ['-v', 'error', '-y', '-i', from, '-map', '0:v:0', '-map', '0:a?',
    // Never wider than 540, never upscaled, even sides for H.264.
    '-vf', "scale='min(540,iw)':-2", '-fps_mode', 'passthrough',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p',
    // A keyframe every second, so a jump of the playhead needs little before it.
    '-g', '30', '-keyint_min', '30', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', part]
  const ok = await new Promise<boolean>(done => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PATH } })
    let said = ''
    p.stderr.on('data', d => { said += d })
    p.on('error', () => done(false))
    p.on('close', code => { if (code) console.error(`A preview of ${from} could not be made: ${said.trim().slice(-300)}`); done(code === 0) })
  })
  if (!ok) { await rm(part, { force: true }); return null }
  await rename(part, out)
  return out
}
