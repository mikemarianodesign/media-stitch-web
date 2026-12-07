// Hear what is in a sound.

import { accents, beatTime, findBeat } from '../core/beat.ts'
import { loudness } from '../core/critique.ts'

const mono = (b: AudioBuffer) => {
  const all = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))
  return all.length === 1 ? all[0]! : all[0]!.map((v, i) => all.reduce((s, c) => s + c[i]!, 0) / all.length)
}
/** The beat, counted from the start of a bar if that can be told, and how hard each beat lands. */
export function beatIn(b: AudioBuffer, [from, to]: [number, number] = [0, Infinity]) {
  const x = mono(b).subarray(Math.round(from * 48000), Math.round(Math.min(to, b.duration) * 48000)), beat = findBeat(x)
  if (!beat) return null
  const { beats, bar } = accents(x, beat)
  return { beat: { bpm: beat.bpm, first: beatTime(beat, bar ?? 0) + from }, beats: beats.slice(bar ?? 0), bars: bar !== null }
}

export async function listen(url: string, part: [number, number] = [0, Infinity]) {
  const b = await fetch(url).then(r => r.arrayBuffer()).then(x => new OfflineAudioContext(2, 1, 48000).decodeAudioData(x)).catch(() => { throw new Error('There is no sound in that file') })
  const channels = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).subarray(Math.round(part[0] * 48000), Math.round(Math.min(part[1], b.duration) * 48000)))
  // The loudest fiftieth of a second.
  let peak = 0, at = 0, most = 0
  for (let h = 0; h * 960 < channels[0]!.length; h++) {
    let s = 0
    for (const c of channels) for (let i = h * 960; i < Math.min((h + 1) * 960, c.length); i++) { s += c[i]! ** 2; peak = Math.max(peak, Math.abs(c[i]!)) }
    if (s > most) { most = s; at = h * 0.02 }
  }
  return { music: b.duration > 4 ? beatIn(b, part) : null, peak, at: at + part[0], levels: loudness(channels).levels }
}
