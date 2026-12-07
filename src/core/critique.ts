// What can be measured about a finished video: pictures and sound in, findings out. Pure; the page decodes.

export const RATE = 30

/** One small RGBA frame at a time, in order, RATE a second. */
export class Watcher {
  /** Per frame: how uneven it is (0 is one flat colour), its brightness, how far from the frame before, and the share not the background colour. */
  private detail: number[] = []
  private mean: number[] = []
  private diff: number[] = []
  private cover: number[] = []
  private last: Float32Array | null = null
  private hues = new Array<number>(12).fill(0)

  add(px: Uint8ClampedArray) {
    const n = px.length / 4, luma = new Float32Array(n), count = [0, 1, 2].map(() => new Uint32Array(256))
    let sum = 0, squares = 0, change = 0
    for (let i = 0; i < n; i++) {
      const r = px[i * 4]!, g = px[i * 4 + 1]!, b = px[i * 4 + 2]!
      count[0]![r]!++; count[1]![g]!++; count[2]![b]!++
      const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      luma[i] = y; sum += y; squares += y * y
      if (this.last) change += Math.abs(y - this.last[i]!)
    }
    const median = count.map(c => { let seen = 0, v = 0; while (v < 255 && (seen += c[v]!) < n / 2) v++; return v })
    let drawn = 0
    for (let i = 0; i < n; i++)
      if (Math.abs(px[i * 4]! - median[0]!) > 25 || Math.abs(px[i * 4 + 1]! - median[1]!) > 25 || Math.abs(px[i * 4 + 2]! - median[2]!) > 25) drawn++
    if (this.mean.length % 15 === 0) this.colours(px)
    this.mean.push(sum / n)
    this.detail.push(Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)))
    this.diff.push(change / n)
    this.cover.push(drawn / n)
    this.last = luma
  }

  private colours(px: Uint8ClampedArray) {
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i]!, g = px[i + 1]!, b = px[i + 2]!, max = Math.max(r, g, b), c = max - Math.min(r, g, b)
      if (max < 90 || c < max * 0.45) continue
      const h = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4
      this.hues[Math.floor(h * 2) % 12]!++
    }
  }

  result() {
    const { diff, detail, mean, cover } = this, n = diff.length
    // A cut is a frame far more different from the last than its neighbours are.
    const cuts: number[] = []
    for (let i = 1; i < n; i++) {
      const near = diff.slice(Math.max(0, i - 8), i + 8).sort((a, b) => a - b)
      const usual = near[near.length >> 1]!
      // Or than what led up to it: a jump cut into something already moving.
      const before = Math.max(0.003, ...diff.slice(Math.max(1, i - 4), i))
      if ((diff[i]! > Math.max(0.06, 4 * usual) || (i > 4 && diff[i]! > Math.max(0.035, 8 * before))) && diff[i]! >= Math.max(...diff.slice(Math.max(0, i - 2), i + 3))) cuts.push(i)
    }
    // A whip, slide or zoom between scenes: much of the frame changing for a fifth of a second or so. Footage that always does that is not one.
    const usual = [...diff].sort((a, b) => a - b)[n >> 1] ?? 0
    const moves = runs(diff.map(d => d > Math.max(0.045, 3 * usual)), 5 / RATE).filter(([a, b]) => a > 0.1 && b - a < 2)
    const blank = detail.map((d, i) => d < 0.02 || cover[i]! < 0.005)
    const flash = (i: number) => mean[i]! > 0.85 && detail[i]! < 0.08
    const empty = runs(blank, 0.2)
    const still = runs(diff.map(d => d < 0.002), 0)
    const names = ['red', 'orange', 'yellow', 'lime', 'green', 'teal-green', 'cyan', 'sky', 'blue', 'violet', 'magenta', 'pink']
    const all = this.hues.reduce((a, b) => a + b, 0)
    const end = still.at(-1)
    return {
      cuts: cuts.map(i => i / RATE),
      moves,
      badCuts: cuts.filter(i => blank[i] || flash(i) || blank[Math.min(i + 1, n - 1)]).map(i => i / RATE),
      blank: empty,
      sparse: runs(cover.map(c => c < 0.03), 0.2).filter(r => !empty.some(e => e[0] <= r[0] && r[1] <= e[1])),
      stillest: still.reduce((a, b) => b[1] - b[0] > a[1] - a[0] ? b : a, [0, 0] as Run),
      endHold: end && end[1] >= n / RATE - 0.1 ? end[1] - end[0] : 0,
      hues: all < 50 ? [] : this.hues.map((v, i) => ({ name: names[i]!, share: Math.round(v / all * 100) })).filter(h => h.share >= 8).sort((a, b) => b.share - a.share),
    }
  }
}

type Run = [number, number]
function runs(mask: boolean[], least: number): Run[] {
  const out: Run[] = []
  let from = -1
  for (let i = 0; i <= mask.length; i++) {
    if (mask[i] && from < 0) from = i
    if (!mask[i] && from >= 0) { if ((i - from) / RATE >= least) out.push([from / RATE, i / RATE]); from = -1 }
  }
  return out
}

// MARK: sound

/** Integrated loudness and range (ITU-R BS.1770, EBU R128) of 48 kHz channels, and the sample peak. */
export function loudness(channels: Float32Array[]) {
  const HOP = 4800   // a tenth of a second
  const power = new Float64Array(Math.floor(channels[0]!.length / HOP))
  let peak = 0
  for (const x of channels) {
    for (const v of x) { const a = Math.abs(v); if (a > peak) peak = a }
    const y = filter(filter(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [-1.69065929318241, 0.73248077421585]), [1, -2, 1], [-1.99004745483398, 0.99007225036621])
    for (let h = 0; h < power.length; h++) for (let i = h * HOP; i < (h + 1) * HOP; i++) power[h]! += y[i]! * y[i]! / HOP
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
  const db = (p: number) => -0.691 + 10 * Math.log10(p)
  const windows = (hops: number) => Array.from({ length: Math.max(0, power.length - hops + 1) }, (_, i) => mean([...power.subarray(i, i + hops)]))
  const gated = (w: number[], below: number) => {
    const loud = w.filter(p => db(p) > -70)
    if (!loud.length) return []
    const floor = db(mean(loud)) - below
    return loud.filter(p => db(p) > floor)
  }
  const whole = gated(windows(4), 10), slow = gated(windows(30), 20).map(db).sort((a, b) => a - b)
  return {
    lufs: whole.length ? db(mean(whole)) : -Infinity,
    range: slow.length ? slow[Math.floor((slow.length - 1) * 0.95)]! - slow[Math.floor((slow.length - 1) * 0.1)]! : 0,
    peak: 20 * Math.log10(peak),
  }
}
function filter(x: Float32Array, b: [number, number, number], a: [number, number]): Float32Array {
  const y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i]! + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2
    x2 = x1; x1 = x[i]!; y2 = y1; y1 = v
    y[i] = v
  }
  return y
}

/** Bring 48 kHz channels, in place, to -14 LUFS with no peak over -2.5 dB (encoding adds up to about 1). Near silence is left alone, and nothing is raised past recognition. */
export function master(channels: Float32Array[], target = -14, ceiling = -2.5) {
  const was = loudness(channels)
  if (was.lufs < -50) return
  const raw = channels.map(c => c.slice())
  let up = Math.min(target - was.lufs, 18)
  // Holding the peaks down takes some loudness with it, so look again.
  for (let round = 0; round < 6; round++) {
    const gain = 10 ** (up / 20)
    raw.forEach((c, n) => { const out = channels[n]!; for (let i = 0; i < c.length; i++) out[i] = c[i]! * gain })
    limit(channels, 10 ** (ceiling / 20))
    const short = target - loudness(channels).lufs
    if (Math.abs(short) < 0.2 || up >= 18) break
    up = Math.min(up + short, 18)
  }
}
/** Turned down for the length of a peak: easing in over 5 ms and out over 100. */
function limit(channels: Float32Array[], most: number) {
  const STEP = 48, n = channels[0]!.length, blocks = Math.ceil(n / STEP), g = new Float32Array(blocks + 1).fill(1)
  // A gain at every edge between blocks, low enough for both sides of it.
  for (let i = 0; i < n; i++) {
    let a = 0
    for (const c of channels) a = Math.max(a, Math.abs(c[i]!))
    if (a <= most) continue
    const k = Math.floor(i / STEP), v = most / a
    if (v < g[k]!) g[k] = v
    if (v < g[k + 1]!) g[k + 1] = v
  }
  for (let k = blocks - 1; k >= 0; k--) g[k] = Math.min(g[k]!, 1 - (1 - g[k + 1]!) * 0.6)
  for (let k = 1; k <= blocks; k++) g[k] = Math.min(g[k]!, 1 - (1 - g[k - 1]!) * 0.97)
  for (const c of channels) for (let i = 0; i < n; i++) { const k = Math.floor(i / STEP), f = i % STEP / STEP; c[i] = c[i]! * (g[k]! * (1 - f) + g[k + 1]! * f) }
}

/** Where sounds start: sudden rises in energy, in the treble or, for a thump under music, in the bass. */
export function onsets(x: Float32Array, rate = 48000): number[] {
  const HOP = 240, hops = Math.floor(x.length / HOP), treble = new Float64Array(hops), bass = new Float64Array(hops)
  let low = 0
  const k = 1 - Math.exp(-2 * Math.PI * 150 / rate)
  for (let h = 0; h < hops; h++) for (let i = Math.max(1, h * HOP); i < (h + 1) * HOP; i++) {
    treble[h]! += (x[i]! - x[i - 1]!) ** 2 / HOP
    low += k * (x[i]! - low)
    bass[h]! += low * low / HOP
  }
  /** `over`: hops a level is taken across, a low note needing longer. */
  const starts = (e: Float64Array, over: number, least: number, quiet: number) => {
    const level = Array.from(e, (_, i) => { let s = 0; for (let j = Math.max(0, i - over + 1); j <= i; j++) s += e[j]!; return 10 * Math.log10(s / over + quiet) })
    const back = over * 2 + 2
    const rise = level.map((v, i) => i < back ? 0 : v - Math.max(...level.slice(i - back, i - over + 1)))
    return rise.flatMap((r, i) => r > least && r >= Math.max(...rise.slice(Math.max(0, i - 6), i + 7)) ? [i * HOP / rate] : [])
  }
  const out: number[] = []
  // Both at once are one sound.
  for (const t of [...starts(treble, 1, 4, 1e-9), ...starts(bass, 4, 6, 1e-6)].sort((a, b) => a - b)) if (!out.length || t - out.at(-1)! > 0.05) out.push(t)
  return out
}

// MARK: in words

export interface Measured {
  width: number; height: number; duration: number
  picture: ReturnType<Watcher['result']>
  sound: ReturnType<typeof loudness> | null
  hits: { at: number; off: number | null }[]
  /** Sounds starting, a second. */
  busy?: number
}

/** `footage`: something to be made into a video, so not judged as one. */
export function findings(m: Measured, footage = false): string {
  const p = m.picture, s = (v: number) => v.toFixed(2), spans = (r: Run[]) => r.map(([a, b]) => `${s(a)}-${s(b)}`).join(', ') || 'none'
  const quiet = p.stillest[1] - p.stillest[0]
  const out = [
    `${m.width}x${m.height}, ${s(m.duration)} s`,
    `cuts (${p.cuts.length}): ${p.cuts.map(s).join(', ') || 'none'}`,
    `fast moves between scenes (${p.moves.length}): ${spans(p.moves)}`,
    `cuts whose first frame is nearly one flat colour (blank, a flash, or the words are not in yet): ${p.badCuts.map(s).join(', ') || 'none'}${p.badCuts.length > 2 ? '  FAIL (more than 2)' : ''}`,
    `blank, one flat colour for 0.2 s or more: ${spans(p.blank)}`,
    `sparse, under 3% of the frame drawn (a gap between scenes, or meant?): ${spans(p.sparse)}`,
    `longest with nothing moving: ${s(p.stillest[0])}-${s(p.stillest[1])} (${s(quiet)} s)${quiet > 4 ? '  FAIL (over 4 s)' : ''}`,
    `end hold: ${s(p.endHold)} s${p.endHold < 1.5 ? '  FAIL (under 1.5 s)' : ''}`,
    `strong colours: ${p.hues.map(h => `${h.name} ${h.share}%`).join(', ') || 'none'}`,
  ]
  if (!m.sound) out.push('sound: none')
  else if (!Number.isFinite(m.sound.lufs)) out.push('sound: there is a track, and it is SILENT')
  else out.push(`sound: ${m.sound.lufs.toFixed(1)} LUFS, range ${m.sound.range.toFixed(1)} LU, peak ${m.sound.peak.toFixed(1)} dB`
    + (Math.abs(m.sound.lufs + 14) > 1 ? '  (aim for -14 LUFS)' : '') + (m.sound.peak > -1 ? '  (peak above -1)' : ''))
  if (m.hits.length && (m.busy ?? 0) > 3) out.push(`the sound has something starting ${m.busy!.toFixed(0)} times a second, so a near hit below proves little`)
  for (const h of m.hits) out.push(`hit at ${s(h.at)}: ${h.off === null ? 'no sound starts anywhere' : Math.abs(h.off) > 0.15 ? 'no sound could be made out starting within 150 ms (music can hide one)' : `nearest sound ${h.off >= 0 ? '+' : ''}${Math.round(h.off * 1000)} ms`}`)
  if (footage) return out.filter(l => !/^(end hold|cuts whose|sparse|strong colours)/.test(l)).map(l => '- ' + l.replace(/  (FAIL )?\(.*$/, '')).join('\n')
  return out.map(l => '- ' + l).join('\n')
}
