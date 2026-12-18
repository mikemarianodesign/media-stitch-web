// The document. Plain JSON on disk: <project>/project.json beside <project>/media/.

import type { Beat } from './beat.ts'

export const FPS = 30

export type Fill = string | Gradient
/** `angle`: for a linear one, which way it runs; for a sweep, where it starts, in degrees clockwise from twelve o'clock. A sweep goes once round the box's middle. */
export interface Gradient { colors: string[]; stops?: number[]; angle?: number; kind?: 'linear' | 'radial' | 'sweep' }
export interface Shadow { color: string; x: number; y: number; blur: number }
/** `cap`: how an open line ends, as a trimmed outline or a path. A gradient colour runs over the whole box, so a sweep follows a ring round. */
/** `dash`: [on, off] in points; round a closed outline a whole number of them fit, starting at its start. */
export interface Stroke { color: Fill; width: number; cap?: 'butt' | 'round' | 'square'; dash?: [number, number] }
/** How a frame arranges what is in it. Padding is at the sides, then above and below. */
export interface Layout { flow: 'row' | 'column'; gap: number; padding: [number, number]; align: 'start' | 'center' | 'end'; justify: 'start' | 'center' | 'end' | 'between'; hug: 'both' | 'width' | 'height' | 'none' }
export const LAYOUT: Layout = { flow: 'row', gap: 20, padding: [40, 24], align: 'center', justify: 'center', hug: 'both' }

/** Takes a colour out of a picture. `reach` is how far from it still counts, `soft` the edge, `spill` how much of its cast to take off what is left. */
export interface GreenScreen { color: string; reach: number; soft: number; spill: number }
export const GREEN: GreenScreen = { color: '#00B140', reach: 0.6, soft: 0.3, spill: 0.7 }
/** Nine-slice: the corners keep their size and the rest takes up the room. How far in each cut is, as a fraction of the picture;
 *  at a cornerScale of 1, a pixel of a corner is a point on the board. */
export interface Slice { left: number; top: number; right: number; bottom: number; cornerScale: number; center: 'stretch' | 'tile' }
export const SLICE: Slice = { left: 0.25, top: 0.25, right: 0.25, bottom: 0.25, cornerScale: 1, center: 'stretch' }
/** Drawn as dots `size` apart, each as big as the layer is solid there, getting smaller by `fade` (0 to 1) towards `angle`
 *  (0 right, 90 down): a halftone print. */
export interface Halftone { size: number; angle: number; fade: number; shape?: 'circle' | 'square' }
export const HALFTONE: Halftone = { size: 8, angle: -90, fade: 0.8, shape: 'circle' }
export const TINTS = ['flat', 'color', 'multiply', 'screen', 'overlay'] as const
export interface Tint { color: string; mode: (typeof TINTS)[number] }
/** A look is only where the dials are, so it can be changed from there. */
export const ADJUST = ['exposure', 'contrast', 'saturation', 'warmth', 'hue'] as const
type Adjust = Record<(typeof ADJUST)[number], number>
const look = (a: Partial<Adjust>): Adjust => ({ exposure: 0, contrast: 0, saturation: 0, warmth: 0, hue: 0, ...a })
export const FILTERS: Record<string, Adjust> = {
  none: look({}), vivid: look({ contrast: 0.12, saturation: 0.3 }), warm: look({ exposure: 0.04, warmth: 0.45, saturation: 0.08 }), cool: look({ warmth: -0.45, contrast: 0.05 }),
  faded: look({ exposure: 0.08, contrast: -0.25, saturation: -0.25 }), dramatic: look({ exposure: -0.06, contrast: 0.35, saturation: -0.2 }), noir: look({ contrast: 0.25, saturation: -1 }),
}

export type LayerType = 'text' | 'rectangle' | 'ellipse' | 'path' | 'image' | 'video' | 'audio' | 'frame'
export type Easing = 'linear' | 'ease' | 'snap' | 'overshoot' | 'bounce' | 'elastic' | 'hold'
export type Reveal = 'fade' | 'rise' | 'blur' | 'pop' | 'typewriter'

/** What a keyframe may hold. Points are [x, y]. */
export interface Animatable {
  center: [number, number]
  size: [number, number]
  rotation: number
  /** Tipped back (its top goes away) and turned (its right side goes away), in degrees, about the anchor. */
  rotateX: number
  rotateY: number
  /** How far off the eye is, in points: near is dramatic, far is flat. */
  perspective: number
  scale: number
  opacity: number
  blur: number
  /** Shapes and frames: blurs what is behind, as far as the fill lets it show. */
  backgroundBlur: number
  cornerRadius: number
  fontSize: number
  reveal: number
  volume: number
  /** The part of the picture shown: x, y, width, height as fractions of it. */
  crop: [number, number, number, number]
  fill: Fill
  textColor: string
  // pictures: nothing at 0, and as far as they go at -1 and 1; hue is in degrees
  exposure: number
  contrast: number
  saturation: number
  warmth: number
  hue: number
  tintAmount: number
  /** Shapes: how much of the outline is drawn, as fractions of the way round it, from twelve o'clock clockwise on an ellipse.
   *  drawTo may pass 1 to go on past the start. Trimmed, only the stroke is drawn: an arc, or a line drawing itself in. */
  drawFrom: number
  drawTo: number
  /** Text on a path: where along it the words sit (their start, middle or end, by align), as a fraction of the way round. */
  pathOffset: number
  /** Text: bent into an arc, as a share of a whole circle: 100 goes all the way round, -100 the same bowed the other way. 0 is straight. */
  bend: number
}
export type Prop = keyof Animatable

/** Sparse: a key holds only what is animated at that moment. Each side eases on its own. */
export interface Keyframe { time: number; values: Partial<Animatable>; in: Easing; out: Easing }

export interface Layer extends Animatable {
  id: string
  type: LayerType
  name: string
  hidden: boolean
  locked: boolean
  /** The frame it is in. Its place is then measured from that frame's top-left corner. */
  parent: string | null
  anchor: [number, number]
  blend: Blend
  stroke: Stroke | null
  shadow: Shadow | null
  // frames: cut off what reaches past the edge; show the contents only as far as the fill is opaque
  clip: boolean
  mask: boolean
  layout: Layout | null
  /** In a frame with a layout: take the room that is left. */
  fillWidth: boolean
  fillHeight: boolean
  // text
  text: string
  /** Whether the box is as big as it says, as big as the words, or as tall as they come out at its width. */
  fit: 'box' | 'width' | 'height'
  font: string
  weight: number
  align: 'left' | 'center' | 'right'
  lineHeight: number
  letterSpacing: number
  revealStyle: Reveal | null
  revealUnit: 'character' | 'word' | 'line'
  /** Path layers: the shape, as SVG path data. Text: the line the words follow, as SVG path data or 'circle' (round the box's
   *  ellipse, from twelve o'clock clockwise), or null for none. Either way it is stretched to the box. */
  path: string | null
  /** Text: a gradient for the letters, over the box of the words; null for textColor. */
  textFill: Gradient | null
  /** Text: every digit as wide as the others, so a clock's numbers keep their place as they change. */
  tabular: boolean
  /** Text on a path: go the other way along it, so words at the bottom of a circle read left to right, their tops to the middle. */
  pathReverse: boolean
  // media
  media: string | null
  sizing: 'fill' | 'fit'
  /** Pictures: stretched in nine parts to the box, instead of filling it or fitting in it. */
  slice: Slice | null
  /** The same picture with its background gone, kept beside the one it was made from. */
  cutout: string | null
  cutoutOn: boolean
  greenScreen: GreenScreen | null
  tint: Tint | null
  halftone: Halftone | null
  mediaDuration: number
  mediaSize: [number, number]
  /** Hold this moment of the footage, in its own seconds. */
  freezeAt: number | null
  trimStart: number
  speed: number
  muted: boolean
  // time: on screen from start up to, but not including, end. null = the board's end.
  start: number
  end: number | null
  keys: Keyframe[]
}

export const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'plus'] as const
export type Blend = (typeof BLENDS)[number]

export interface Board {
  id: string
  name: string
  width: number
  height: number
  duration: number
  background: Fill
  /** Of its music, for things to land on. */
  beat: Beat | null
  /** Paint order: the first layer is at the bottom. */
  layers: Layer[]
}

export interface Doc { version: 1; name: string; boards: Board[] }

export const PRESETS: Record<string, [number, number]> = {
  '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080], Watch: [454, 454],
}

export const newID = () => crypto.randomUUID().slice(0, 8)

/** A preset's name, or a size as "454x454". */
export function boardSize(preset: string): [number, number] | undefined {
  const m = /^(\d+)\s*[x×]\s*(\d+)$/.exec(preset.trim())
  return PRESETS[preset] ?? (m ? [Math.min(Math.max(+m[1]!, 16), 4096), Math.min(Math.max(+m[2]!, 16), 4096)] : undefined)
}

export function newBoard(preset = '9:16', name = 'Board 1', duration = 5): Board {
  const [width, height] = boardSize(preset) ?? PRESETS['9:16']!
  return { id: newID(), name, width, height, duration, background: '#FFFFFF', beat: null, layers: [] }
}

export const newDoc = (name: string, preset?: string, duration?: number): Doc => ({ version: 1, name, boards: [newBoard(preset, undefined, duration)] })

export function newLayer(type: LayerType, board: Board): Layer {
  return {
    id: newID(), type, name: type, hidden: false, locked: false, parent: null,
    clip: true, mask: false, layout: null, fillWidth: false, fillHeight: false,
    center: [board.width / 2, board.height / 2],
    size: type === 'text' ? [board.width * 0.8, 200] : type === 'frame' ? [600, 400] : [300, 300],
    rotation: 0, rotateX: 0, rotateY: 0, perspective: 1500, scale: 1, opacity: 1, blur: 0, backgroundBlur: 0, cornerRadius: 0, anchor: [0.5, 0.5],
    blend: 'normal', fill: type === 'frame' || type === 'path' ? '#FFFFFF00' : '#2A9D8F', stroke: type === 'path' ? { color: '#2A9D8F', width: 8, cap: 'round' } : null, shadow: null,
    text: 'Text', fit: 'box', font: 'Inter', weight: 700, fontSize: 80, textColor: '#000000',
    align: 'center', lineHeight: 1.1, letterSpacing: 0,
    reveal: 1, revealStyle: null, revealUnit: 'word', path: type === 'path' ? 'M0 0 C 100 -60 200 60 300 0' : null, pathReverse: false, pathOffset: 0, bend: 0, textFill: null, tabular: false, drawFrom: 0, drawTo: 1,
    media: null, sizing: 'fill', slice: null, mediaDuration: 0, mediaSize: [0, 0], freezeAt: null, crop: [0, 0, 1, 1], trimStart: 0, speed: 1, muted: false, volume: 1,
    cutout: null, cutoutOn: false, greenScreen: null, tint: null, halftone: null, ...FILTERS.none!, tintAmount: 1,
    start: 0, end: null, keys: [],
  }
}

/** A missing key takes its default, so adding a property never breaks an older file. */
export function decode(raw: any): Doc {
  const boards: Board[] = (raw?.boards ?? []).map((b: any) => {
    const board: Board = { ...newBoard(), ...b, layers: [] }
    board.layers = (b.layers ?? []).map((l: any) => ({ ...newLayer(l.type, board), ...l }))
    tidy(board)
    return board
  })
  return { version: 1, name: raw?.name ?? 'Untitled', boards: boards.length ? boards : [newBoard()] }
}

// MARK: the tree of frames

export function childIndex(ls: Layer[]): Map<string | null, Layer[]> {
  const out = new Map<string | null, Layer[]>()
  for (const l of ls) out.has(l.parent) ? out.get(l.parent)!.push(l) : out.set(l.parent, [l])
  return out
}
/** The frames around a layer, the nearest first. */
export function ancestors(b: Board, l: Layer): Layer[] {
  const out: Layer[] = []
  for (let p = l.parent; p;) {
    const f = b.layers.find(x => x.id === p)
    if (!f || out.includes(f)) break
    out.push(f)
    p = f.parent
  }
  return out
}
/** A layer and everything in it, in paint order. */
export function subtree(b: Board, l: Layer): Layer[] {
  if (l.type !== 'frame') return [l]
  const kids = childIndex(b.layers), walk = (l: Layer): Layer[] => [l, ...(kids.get(l.id) ?? []).flatMap(walk)]
  return walk(l)
}
/** Some layers, less any that are inside another of them. */
export const tops = (b: Board, ls: Layer[]) => ls.filter(l => !ancestors(b, l).some(f => ls.includes(f)))

/** Keeps the list in paint order, a frame's contents straight after it, and nothing in a frame that is not there. */
export function tidy(b: Board) {
  if (!b.layers.some(l => l.parent)) return
  const byID = new Map(b.layers.map(l => [l.id, l]))
  for (const l of b.layers) {
    const seen = new Set([l.id])
    for (let p = l.parent; p;) {
      const f = byID.get(p)
      if (f?.type !== 'frame' || seen.has(p)) { l.parent = null; break }
      seen.add(p)
      p = f.parent
    }
  }
  const kids = childIndex(b.layers), walk = (l: Layer): Layer[] => [l, ...(kids.get(l.id) ?? []).flatMap(walk)]
  b.layers = (kids.get(null) ?? []).flatMap(walk)
}

/** The file a layer shows. */
export const shownMedia = (l: Layer) => l.cutoutOn && l.cutout ? l.cutout : l.media
/** When a layer leaves the screen. A clip with no out-point lasts as long as its footage. */
export function layerEnd(l: Layer, board: Board): number {
  if (l.end !== null) return Math.min(l.end, board.duration)
  if ((l.type === 'video' || l.type === 'audio') && l.mediaDuration > 0 && l.freezeAt === null)
    return Math.min(l.start + (l.mediaDuration - l.trimStart) / l.speed, board.duration)
  return board.duration
}

export function isVisible(l: Layer, board: Board, t: number): boolean {
  if (l.hidden || t < l.start - 1e-6) return false
  const frame = l.parent && board.layers.find(f => f.id === l.parent)
  if (frame && !isVisible(frame, board, t)) return false
  const end = layerEnd(l, board)
  return t < end - 1e-6 || end >= board.duration - 1e-6
}

/** Whether a still of it would leave something out. */
export const moves = (b: Board) => b.layers.some(l => !l.hidden && (l.keys.length > 0 || l.type === 'video' || l.type === 'audio' || l.start > 0 || layerEnd(l, b) < b.duration))

/** Where in its own footage a clip is at a moment on the board. */
export const sourceTime = (l: Layer, t: number) =>
  Math.min(Math.max(l.freezeAt ?? l.trimStart + (t - l.start) * l.speed, 0), Math.max(l.mediaDuration - 0.01, 0))

/** And which of its pictures to show: a little over, so that rounding can never show the one before. Sound needs no such thing, and would be early. */
export const pictureTime = (l: Layer, t: number) => sourceTime(l, t) + 0.008
