// Hear what is in a sound.

import { findBeat } from '../core/beat.ts'
import { loudness } from '../core/critique.ts'

const mono = (b: AudioBuffer) => {
  const all = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))
  return all.length === 1 ? all[0]! : all[0]!.map((v, i) => all.reduce((s, c) => s + c[i]!, 0) / all.length)
}
export function beatIn(b: AudioBuffer, [from, to]: [number, number] = [0, Infinity]) {
  const x = mono(b).subarray(Math.round(from * 48000), Math.round(Math.min(to, b.duration) * 48000)), beat = findBeat(x)
  return beat && { bpm: beat.bpm, first: beat.first + from }
}

export async function listen(url: string, part?: [number, number]) {
  const b = await fetch(url).then(r => r.arrayBuffer()).then(x => new OfflineAudioContext(2, 1, 48000).decodeAudioData(x)).catch(() => { throw new Error('There is no sound in that file') })
  return { beat: beatIn(b, part), duration: b.duration, levels: loudness(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))).levels }
}
