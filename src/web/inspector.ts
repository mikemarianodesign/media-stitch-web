// The panel on the right: properties of what is selected, or of the board.

import { animated, quantize } from '../core/keyframes.ts'
import { ADJUST, BLENDS, FILTERS, GREEN, LAYOUT, SLICE, TINTS, PRESETS, layerEnd, shownMedia, type Layout, type Fill, type Gradient, type Layer, type Prop } from '../core/model.ts'
import { bounds } from '../core/geometry.ts'
import { nearest } from '../core/google.ts'
import { chooseFont, have, weightsOf } from './fonts.ts'
import { icon, iconButton } from './icons.ts'
import { alike, app, board, boardOf, change, chosen as everything, commit, doc, now, preview, rewind, seen, selected, within } from './state.ts'
import { isVector, layerIcon } from './timeline.ts'
import { exportLayers } from './layerexport.ts'
import { toast } from './ui.ts'

const panel = document.getElementById('inspector')!

const EASE = ['ease', 'linear', 'snap', 'overshoot', 'bounce', 'elastic', 'hold']
const round = (v: number) => Math.round(v * 100) / 100
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/** Fields refresh in place; the panel is only rebuilt when it should hold different fields. */
let refreshers: (() => void)[] = []
let shape = ''

export function inspector() {
  const ls = everything(), b = board()
  if (!b) { panel.replaceChildren(); shape = ''; return }
  const l = ls[0]
  const kind = (f: Fill) => typeof f === 'string' ? 'solid' : `${f.kind}${f.colors.length}`
  const key = app.key && l?.keys.find(k => Math.abs(k.time - app.key!.time) < 0.01)
  const next = JSON.stringify([b.id, ls.map(l => l.id), l && ls.length === 1 && alike(l).length > 1, l && [l.type, kind(now(l).fill), !!l.stroke, !!l.shadow, !!l.halftone, !!l.greenScreen, !!l.tint, !!l.slice, l.revealStyle, l.path !== null, l.textFill?.kind ?? null, l.textFill?.colors.length ?? 0, l.freezeAt !== null, animated(l), l.layout && [l.layout.flow, l.layout.hug], parentOf(l)?.layout?.hug], l ? 0 : [kind(b.background), !!b.beat], key && [app.key, Object.keys(key.values)], doc()?.boards.length])
  if (next === shape) { for (const r of refreshers) r(); return }
  shape = next
  refreshers = []
  panel.replaceChildren(...(l ? layerPanel(ls) : boardPanel()))
  for (const r of refreshers) r()
}

// MARK: controls

function section(title: string, kids: (HTMLElement | null | false)[], ...actions: (HTMLElement | null)[]) {
  const s = document.createElement('section'), h = document.createElement('h3'), t = document.createElement('span')
  t.textContent = title
  h.append(t, ...actions.filter(k => k !== null))
  s.append(h, ...kids.filter(k => k instanceof HTMLElement))
  return s
}
function field(label: string, control: HTMLElement, extra?: HTMLElement | null) {
  const f = document.createElement('label')
  f.className = 'field'
  const s = document.createElement('span')
  s.textContent = label
  f.append(s, control)
  if (extra) f.append(extra)
  return f
}
/** A value with a letter or an icon in front. Dragging that sideways changes a number. */
function box(glyph: string, tip: string, control: HTMLElement, extra?: HTMLElement | null) {
  const f = document.createElement('div'), g = glyph.length === 1 ? document.createElement('i') : icon(glyph)
  f.className = 'box'
  if (glyph.length === 1) g.textContent = glyph
  g.classList.add('glyph')
  g.title = tip
  control.ariaLabel = tip
  f.append(g, control)
  if (extra) f.append(extra)
  const drag = scrubs.get(control)
  if (drag) { g.classList.add('scrub'); drag(g) }
  else g.onclick = () => control.focus()
  return f
}
const pair = (...kids: (HTMLElement | null)[]) => { const d = document.createElement('div'); d.className = 'pair'; d.append(...kids.filter(k => k !== null)); return d }
const plus = (tip: string, run: () => void) => iconButton('add', tip, run), minus = (tip: string, run: () => void) => iconButton('remove', tip, run)

function segments(options: [value: string, icon: string, tip: string][], read: () => string, write: (v: string) => void) {
  const d = document.createElement('div')
  d.className = 'segments'
  const all = options.map(([v, i, tip]) => iconButton(i, tip, () => write(v)))
  refreshers.push(() => all.forEach((b, n) => { b.ariaPressed = String(options[n]![0] === read()) }))
  d.append(...all)
  return d
}

/** While a number is being dragged its edits are shown and not sent. */
let scrubbing = false
const send = (edits: any[]) => { scrubbing ? preview(edits) : void commit(edits) }
const scrubs = new WeakMap<HTMLElement, (g: HTMLElement) => void>()

function number(read: () => number, write: (v: number) => void, o: { min?: number; max?: number; step?: number; mixed?: () => boolean } = {}) {
  const show = () => { const m = o.mixed?.(); i.value = m ? '' : String(round(read())); i.placeholder = m ? 'Mixed' : '' }
  const i = document.createElement('input')
  i.type = 'number'
  i.step = String(o.step ?? 1)
  if (o.min !== undefined) i.min = String(o.min)
  if (o.max !== undefined) i.max = String(o.max)
  i.onchange = () => {
    const v = i.valueAsNumber
    if (Number.isFinite(v) && (o.mixed?.() || Math.abs(v - round(read())) > 1e-9)) write(Math.min(Math.max(v, o.min ?? -1e6), o.max ?? 1e6))
    show()
  }
  i.onkeydown = e => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { show(); i.blur() } }
  scrubs.set(i, g => {
    let from = 0, x = 0, last = 0, on = false
    const to = (v: number, live: boolean) => { rewind(); scrubbing = live; write(v); scrubbing = false }
    g.onpointerdown = e => { if (e.button) return; e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); on = true; from = last = round(read()); x = e.clientX; g.setPointerCapture(e.pointerId) }
    g.onpointermove = e => {
      if (!on) return
      const step = (o.step ?? 1) * (e.shiftKey ? 10 : 1)
      const v = Math.min(Math.max(round(from + Math.round((e.clientX - x) / 2) * step), o.min ?? -1e6), o.max ?? 1e6)
      if (v !== last) to(last = v, true)
    }
    g.onpointerup = () => { if (!on) return; on = false; last !== from ? to(last, false) : (i.focus(), i.select()) }
    g.onpointercancel = () => { if (!on) return; on = false; rewind(); preview([]) }
  })
  refreshers.push(() => { if (document.activeElement !== i) show() })
  return i
}
function fontButton(read: () => string, pick: (family: string) => void) {
  const b = document.createElement('button'), name = document.createElement('span')
  b.className = 'choosefont'
  b.type = 'button'
  b.ariaHasPopup = 'listbox'
  b.append(name, icon('keyboard_arrow_down'))
  b.onclick = () => chooseFont(b, read(), pick)
  refreshers.push(() => { name.textContent = read(); name.style.fontFamily = `"${read()}", Inter` })
  return b
}
function choice(options: string[] | (() => string[]), read: () => string, write: (v: string) => void, name: (s: string) => string = cap) {
  const s = document.createElement('select')
  s.onchange = () => { write(s.value); s.blur() }
  refreshers.push(() => {
    const v = read(), list = typeof options === 'function' ? options() : options
    const all = list.includes(v) ? list : [...list, v]
    if ([...s.options].map(o => o.value).join() !== all.join()) s.replaceChildren(...all.map(o => new Option(name(o), o)))
    s.value = v
  })
  return s
}
function check(read: () => boolean, write: (v: boolean) => void) {
  const i = document.createElement('input')
  i.type = 'checkbox'
  i.onchange = () => write(i.checked)
  refreshers.push(() => { i.checked = read() })
  return i
}
function button(text: string, run: () => void) {
  const b = document.createElement('button')
  b.textContent = text
  b.onclick = run
  return b
}
/** A swatch and a hex. The swatch cannot show alpha, so it keeps whatever the hex says. */
function colour(read: () => string, write: (v: string) => any[], extra?: HTMLElement) {
  const d = document.createElement('div'), sw = document.createElement('input'), hex = document.createElement('input')
  d.className = 'colour'
  sw.type = 'color'
  const solid = () => { const h = read().replace('#', ''); return '#' + (h.length <= 4 ? [...h.slice(0, 3)].map(c => c + c).join('') : h.slice(0, 6)) }
  const alpha = () => { const h = read().replace('#', ''); return h.length === 8 ? h.slice(6) : h.length === 4 ? h[3]! + h[3]! : '' }
  sw.oninput = () => { rewind(); preview(write(sw.value + alpha())) }
  sw.onchange = () => { rewind(); commit(write(sw.value + alpha())) }
  hex.onchange = () => {
    if (/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex.value)) commit(write('#' + hex.value.replace('#', '')))
    else hex.value = read()
  }
  hex.onkeydown = e => { if (e.key === 'Enter') hex.blur() }
  hex.spellcheck = false
  hex.ariaLabel = 'Hex'
  refreshers.push(() => { sw.value = solid(); if (document.activeElement !== hex) hex.value = read() })
  sw.ariaLabel = 'Color'
  d.append(sw, hex)
  if (extra) d.append(extra)
  return d
}

function fillFields(read: () => Fill, write: (f: Fill) => any[]): HTMLElement[] {
  const f = read(), g = f as Gradient
  const type = box('contrast', 'Fill type', choice(['solid', 'linear', 'radial', 'sweep'], () => { const f = read(); return typeof f === 'string' ? 'solid' : f.kind ?? 'linear' }, v => {
    const f = read()
    if (v === 'solid') commit(write(typeof f === 'string' ? f : f.colors[0]!))
    else if (typeof f === 'string') commit(write({ colors: [f, '#' + f.replace('#', '').slice(0, 6).padEnd(6, '0') + '00'], angle: 90, kind: v as any }))
    else commit(write({ ...f, kind: v as any }))
  }))
  if (typeof f === 'string') return [type, colour(() => { const f = read(); return typeof f === 'string' ? f : f.colors[0]! }, write)]
  const at = (i: number) => (read() as Gradient).colors?.[i] ?? '#000000'
  const stops = g.colors.map((_, i) => {
    const row = colour(() => at(i), v => write({ ...(read() as Gradient), colors: (read() as Gradient).colors.map((c, j) => j === i ? v : c) }))
    if (g.colors.length > 2) row.append(minus('Remove this color', () => { const g = read() as Gradient; commit(write({ ...g, stops: undefined, colors: g.colors.filter((_, j) => j !== i) })) }))
    return row
  })
  const more = plus('Add a color', () => { const g = read() as Gradient; commit(write({ ...g, stops: undefined, colors: [...g.colors, g.colors.at(-1)!] })) })
  const row = pair(type, g.kind === 'radial' ? more : box('rotate_right', 'Angle', number(() => (read() as Gradient).angle ?? 90, v => send(write({ ...(read() as Gradient), angle: v })))))
  if (g.kind !== 'radial') stops.at(-1)!.append(more)
  return [row, ...stops]
}

// MARK: a layer

function layerPanel(chosen: Layer[]): HTMLElement[] {
  const ids = chosen.map(l => l.id)
  // Found again each time: the document under the panel is replaced on every change.
  const all = () => everything().filter(l => ids.includes(l.id))
  const first = () => all()[0] ?? chosen[0]!
  const cur = () => now(first())
  const edits = (p: any) => all().flatMap(l => change(l, p))
  const set = (p: any) => send(edits(p))
  /** Whether the ones selected differ. */
  const mixed = (p: keyof Layer) => () => new Set(all().map(l => JSON.stringify(now(l)[p]))).size > 1

  /** A diamond beside an animatable value: filled where there is a key. Click to add or remove one. */
  const diamond = (p: Prop) => {
    const b = button('', () => {
      const t = quantize(app.time)
      const had = keyed()
      commit(all().flatMap((l): any[] => had ? (l.keys.some(k => Math.abs(k.time - t) < 0.01 && k.values[p] !== undefined) ? [{ op: 'deleteKey', layer: l.id, time: t, prop: p }] : [])
        : [{ op: 'keyframe', layer: l.id, time: t, props: { [p]: now(l)[p] } }]))
    })
    const keyed = () => first().keys.some(k => Math.abs(k.time - quantize(app.time)) < 0.01 && k.values[p] !== undefined)
    b.className = 'diamond'
    refreshers.push(() => {
      b.classList.toggle('on', keyed())
      b.classList.toggle('has', animated(first()).includes(p))
      b.title = b.ariaLabel = keyed() ? `Remove the ${p} keyframe` : `Add a ${p} keyframe here`
    })
    return b
  }
  const num = (glyph: string, tip: string, p: Prop, o: any = {}) => box(glyph, tip, number(() => cur()[p] as number, v => set({ [p]: v }), { ...o, mixed: mixed(p) }), diamond(p))
  const pct = (glyph: string, tip: string, p: Prop, max = 100) => box(glyph, `${tip} (%)`, number(() => (cur()[p] as number) * 100, v => set({ [p]: v / 100 }), { min: 0, max, step: 1, mixed: mixed(p) }), diamond(p))
  const l = chosen[0]!, one = chosen.length === 1
  const visual = chosen.every(l => l.type !== 'audio'), text = chosen.every(l => l.type === 'text'), media = one && (l.type === 'video' || l.type === 'audio')
  const picture = one && (l.type === 'image' || l.type === 'video')
  const boxy = one && ['rectangle', 'image', 'video', 'frame'].includes(l.type)
  const out: (HTMLElement | null)[] = []

  const title = document.createElement('h2'), name = document.createElement('span')
  refreshers.push(() => { name.textContent = one ? first().name : `${all().length} layers` })
  const order = (to: string) => { commit(all().map(l => ({ op: 'order', layer: l.id, to }))) }
  const across = new Set(chosen.map(l => boardOf(l.id))).size > 1
  title.append(icon(one ? layerIcon(l) : 'dashboard'), name,
    ...(one && l.type === 'frame' ? [iconButton('ungroup', 'Take the frame away and leave what is in it (⇧⌘G)', () => actions.ungroup())] : []),
    ...(one && alike(l).length > 1 ? [iconButton('select_all', `Select every layer called “${l.name}”, on all boards (⌥⌘A)`, () => actions.alike())] : []),
    iconButton('flip_to_front', 'Bring forward (⌘])', () => order('forward')), iconButton('flip_to_back', 'Send backward (⌘[)', () => order('backward')),
    ...(visual && !across ? [iconButton('download', one ? 'Export on its own, cropped, at any size' : 'Export each on its own, cropped, at any size', () => exportLayers(selected()))] : []),
    iconButton('content_copy', 'Duplicate (⌘D)', () => actions.duplicate()), iconButton('delete', 'Delete', () => actions.remove()))
  out.push(title)

  const key = app.key && l.keys.find(k => Math.abs(k.time - app.key!.time) < 0.01)
  if (one && key) {
    const k = () => first().keys.find(k => Math.abs(k.time - app.key!.time) < 0.01) ?? key
    const ease = (side: 'in' | 'out') => choice(side === 'in' ? EASE.filter(e => e !== 'hold') : ['ease', 'linear', 'hold'], () => k()[side], v => { commit([{ op: 'easeKey', layer: l.id, time: k().time, [side]: v }]) })
    out.push(section(`Keyframe at ${round(key.time)} s`, [pair(box('line_end', 'How it arrives', ease('in')), box('line_start', 'How it leaves', ease('out')))],
      iconButton('delete', 'Delete keyframe', () => { commit([{ op: 'deleteKey', layer: l.id, time: k().time }]); app.key = null })))
  }

  if (visual) {
    /** One layer lines up with what it is in; several line up with each other. */
    const align = (i: 0 | 1, at: 0 | 0.5 | 1) => {
      const b = board()!, ls = all().filter(l => !l.locked)
      if (!ls.length) return
      // In their frame's own space if they share one, so a turned frame lines things up its own way.
      const f = ls.every(l => l.parent === ls[0]!.parent) ? ls[0]!.parent : null, put = ls.map(l => within(seen(l), f)), boxes = put.map(l => bounds([l]))
      const home = f ? now(b.layers.find(l => l.id === f)!).size : [b.width, b.height]
      const span = (r: { x0: number; y0: number; x1: number; y1: number }) => i ? [r.y0, r.y1] as const : [r.x0, r.x1] as const
      const [lo, hi] = ls.length > 1 ? span(bounds(put)) : [0, home[i]!]
      commit(ls.flatMap((l, n) => {
        const [a, z] = span(boxes[n]!), center = [...put[n]!.center] as [number, number]
        center[i] = Math.round((center[i]! + lo + (hi - lo) * at - (a + (z - a) * at)) * 10) / 10
        return change(l, { center: f === l.parent ? center : within({ ...put[n]!, center }, l.parent).center })
      }))
    }
    const bar = document.createElement('div')
    bar.className = 'aligns'
    bar.append(iconButton('align_horizontal_left', 'Align left', () => align(0, 0)), iconButton('align_horizontal_center', 'Align centers', () => align(0, 0.5)), iconButton('align_horizontal_right', 'Align right', () => align(0, 1)),
      iconButton('align_vertical_top', 'Align top', () => align(1, 0)), iconButton('align_vertical_center', 'Align middles', () => align(1, 0.5)), iconButton('align_vertical_bottom', 'Align bottom', () => align(1, 1)))
    const edge = (p: 'x' | 'y', i: 0 | 1) => box(p.toUpperCase(), i ? 'Top edge' : 'Left edge', number(() => cur().center[i] - cur().size[i] / 2, v => set({ [p]: v })), diamond('center'))
    // Wider or taller from the top-left, which is how a number is read.
    const side = (glyph: string, tip: string, i: 0 | 1) => box(glyph, tip, number(() => cur().size[i], v => {
      const c = cur(), size = [...c.size] as [number, number], center = [...c.center] as [number, number]
      center[i] += (v - size[i]) / 2; size[i] = v
      set({ size, center })
    }, { min: 1 }), diamond('size'))
    out.push(section('Layout', [!across && bar, one && pair(edge('x', 0), edge('y', 1)), one && pair(side('W', 'Width', 0), side('H', 'Height', 1)),
      pair(num('rotate_right', 'Rotation', 'rotation'), pct('zoom_out_map', 'Scale', 'scale', 2000))]))
    out.push(section('3D', [pair(num('X', 'Tip back or forward', 'rotateX'), num('Y', 'Turn left or right', 'rotateY')),
      pair(box('Z', 'Perspective (%): more is more dramatic', number(() => 150_000 / cur().perspective, v => set({ perspective: Math.round(150_000 / v) }), { min: 10, max: 500, step: 5, mixed: mixed('perspective') }), diamond('perspective')))]))
  }
  const home = one ? parentOf(l) : undefined
  if (one && home?.layout && visual) out.push(section('In its frame', [pair(
    field('Fill width', check(() => first().fillWidth, v => set({ fillWidth: v }))), field('Fill height', check(() => first().fillHeight, v => set({ fillHeight: v }))))]))
  if (one && l.type === 'frame') {
    const y = () => first().layout ?? LAYOUT, write = (p: Partial<Layout>) => set({ layout: p })
    const hug = (i: 0 | 1) => check(() => y().hug === 'both' || y().hug === (i ? 'height' : 'width'), v => {
      const on = (a: 0 | 1) => a === i ? v : y().hug === 'both' || y().hug === (a ? 'height' : 'width')
      // Let go of, it stays the size it was.
      set({ size: now(first()).size, layout: { hug: on(0) ? on(1) ? 'both' : 'width' : on(1) ? 'height' : 'none' } })
    })
    out.push(section('Frame', [pair(field('Clip', check(() => first().clip, v => set({ clip: v }))), field('Mask', check(() => first().mask, v => set({ mask: v }))))]))
    out.push(section('Auto layout', l.layout ? [
      pair(box('view_column', 'Direction', choice(['row', 'column'], () => y().flow, v => write({ flow: v as any }))), box('space_bar', 'Gap', number(() => y().gap, v => write({ gap: v })))),
      pair(box('W', 'Padding at the sides', number(() => y().padding[0], v => write({ padding: [v, y().padding[1]] }), { min: 0 })), box('H', 'Padding above and below', number(() => y().padding[1], v => write({ padding: [y().padding[0], v] }), { min: 0 }))),
      pair(box('horizontal_distribute', 'Along it', choice(['start', 'center', 'end', 'between'], () => y().justify, v => write({ justify: v as any }))), box('padding', 'Across it', choice(['start', 'center', 'end'], () => y().align, v => write({ align: v as any })))),
      pair(field('Hug width', hug(0)), field('Hug height', hug(1)))] : [],
    l.layout ? minus('Remove the layout', () => unlay(first())) : plus('Arrange what is inside in a row or a column', () => lay(first()))))
  }
  if (text) out.push(section('Text', [
    one && box('fit_width', 'Box', choice(['box', 'width', 'height'], () => first().fit, v => set(v === 'width' ? { fit: v } : { fit: v, size: now(first()).size }), s => ({ box: 'Fixed size', width: 'As wide as the words', height: 'As tall as the words' })[s]!)),
    box('text_fields', 'Font', fontButton(() => first().font, async family => { try { await have(family) } catch (e) { return toast((e as Error).message) } send(all().flatMap(l => change(l, { font: family, weight: nearest(weightsOf(family), l.weight) }))) })),
    pair(box('format_size', 'Size', number(() => cur().fontSize, v => set({ fontSize: v }), { min: 4, max: 800, mixed: mixed('fontSize') }), diamond('fontSize')), box('B', 'Weight', choice(() => weightsOf(first().font).map(String), () => String(first().weight), v => set({ weight: Number(v) })))),
    pair(box('format_line_spacing', 'Line height', number(() => first().lineHeight, v => set({ lineHeight: v }), { min: 0.5, max: 3, step: 0.05, mixed: mixed('lineHeight') })), box('format_letter_spacing', 'Letter spacing (% of size)', number(() => first().letterSpacing, v => set({ letterSpacing: v }), { min: -20, max: 100, mixed: mixed('letterSpacing') }))),
    one && pair(box('123', 'Digits all the same width, so numbers keep their place as they change', check(() => first().tabular, v => set({ tabular: v }))), null),
    segments([['left', 'format_align_left', 'Align text left'], ['center', 'format_align_center', 'Center text'], ['right', 'format_align_right', 'Align text right']], () => first().align, v => set({ align: v })),
    ...(one ? fillFields(() => first().textFill ?? cur().textColor, f => typeof f === 'string' ? edits({ textColor: f, textFill: null }) : edits({ textFill: f })) : [colour(() => cur().textColor, v => edits({ textColor: v }), diamond('textColor'))]),
    one && field('Reveal', choice(['none', 'fade', 'rise', 'blur', 'pop', 'typewriter'], () => first().revealStyle ?? 'none', v => {
      if (v === 'none') return set({ revealStyle: null })
      // Choosing a reveal should show one, so the first choice also writes the two keys that play it.
      const l = first(), fresh = !animated(l).includes('reveal')
      commit([{ op: 'set', layer: l.id, props: { revealStyle: v } }, ...(fresh ? [{ op: 'animate', layer: l.id, at: l.start, duration: Math.min(0.8, layerEnd(l, board()!) - l.start), from: { reveal: 0 }, to: { reveal: 1 }, easing: 'easeOut' }] : [])])
    })),
    one && field('On a path', choice(['none', 'circle', 'circle, reversed', ...(l.path && l.path !== 'circle' ? ['custom'] : [])],
      () => !first().path ? 'none' : first().path !== 'circle' ? 'custom' : first().pathReverse ? 'circle, reversed' : 'circle',
      v => v === 'custom' ? undefined : set(v === 'none' ? { path: null } : { path: 'circle', pathReverse: v !== 'circle' }))),
    one && !l.path ? pair(num('looks', 'Curve (% of a circle; below 0 bows down)', 'bend', { min: -100, max: 100, step: 5 }), null) : null,
    one && l.path ? pair(pct('rotate_right', 'Along the path', 'pathOffset'), box('swap_horiz', 'Go the other way', check(() => first().pathReverse, v => set({ pathReverse: v })))) : null,
    one && l.revealStyle ? pair(box('title', 'Reveal by', choice(['word', 'character', 'line'], () => first().revealUnit, v => set({ revealUnit: v }))), pct('animation', 'Revealed', 'reveal')) : null]))
  if (picture) {
    const b = iconButton('crop', 'Crop (C, or double-click the picture)', () => actions.crop())
    refreshers.push(() => { b.ariaPressed = String(!!app.cropping) })
    // What the file is, and for one made of pixels how many: past that, an export goes soft.
    const file = shownMedia(l) ?? '', kind = file.match(/\.(\w+)$/)?.[1]?.toUpperCase() ?? '', [mw, mh] = l.mediaSize
    const about = document.createElement('p')
    about.className = 'about'
    about.textContent = isVector(l) ? `${kind} · vector, sharp at any size` : [kind, mw && mh ? `${mw} × ${mh} px` : ''].filter(Boolean).join(' · ')
    out.push(section(l.type === 'video' ? 'Video' : 'Picture', [
      about.textContent ? about : null,
      field('Sizing', choice(l.type === 'image' ? ['fill', 'fit', 'slice'] : ['fill', 'fit'], () => first().slice ? 'slice' : first().sizing, v => set(v === 'slice' ? { slice: {} } : { sizing: v, ...(first().slice ? { slice: null } : {}) }))),
      ...(l.slice ? slicing() : []),
      l.type === 'image' ? cutoutField() : null, ...(media ? sound() : [])], ...(l.slice ? [] : [diamond('crop'), iconButton('restart_alt', 'Reset the crop', () => set({ crop: null })), b])))
  }
  if (picture) {
    const looks = choice(Object.keys(FILTERS), () => Object.entries(FILTERS).find(([, f]) => ADJUST.every(p => Math.abs(f[p] - cur()[p]) < 0.005))?.[0] ?? 'custom', v => { if (FILTERS[v]) set(FILTERS[v]) }, s => s === 'none' ? 'No filter' : cap(s))
    looks.className = 'inhead'
    looks.ariaLabel = 'Filter'
    const dial = (glyph: string, tip: string, p: Prop) => box(glyph, `${tip} (%)`, number(() => (cur()[p] as number) * 100, v => set({ [p]: v / 100 }), { min: -100, max: 100 }), diamond(p))
    out.push(section('Adjust', [pair(dial('exposure', 'Exposure', 'exposure'), dial('tonality', 'Contrast', 'contrast')), pair(dial('invert_colors', 'Saturation', 'saturation'), dial('thermostat', 'Warmth', 'warmth')),
      pair(num('palette', 'Hue (degrees)', 'hue', { min: -180, max: 180 }), null)], looks))
    const g = () => first().greenScreen ?? GREEN, part = (glyph: string, tip: string, p: 'reach' | 'soft' | 'spill') => box(glyph, `${tip} (%)`, number(() => g()[p] * 100, v => set({ greenScreen: { [p]: v / 100 } }), { min: 0, max: 100 }))
    const pick = iconButton('colorize', 'Pick the color to take out from the picture', async () => {
      // With the screen back, or there is nothing there to pick.
      preview([{ op: 'set', layer: l.id, props: { greenScreen: null } }])
      const color = await dropper()
      rewind()
      commit(color ? edits({ greenScreen: { color } }) : [])
    })
    out.push(section('Green screen', l.greenScreen ? [colour(() => g().color, v => edits({ greenScreen: { color: v } }), pick),
      pair(part('zoom_out_map', 'How far from that color to take out', 'reach'), part('blur_linear', 'Soft edge', 'soft')), pair(part('wash', 'Clean the color off what is left', 'spill'), null)] : [],
    l.greenScreen ? minus('Put the background back', () => set({ greenScreen: null })) : plus('Take out a green screen, or any plain background color', async () => { const color = await actions.backdropOf(first()); set({ greenScreen: color ? { color } : {} }) })))
    out.push(section('Tint', l.tint ? [colour(() => first().tint?.color ?? '#000000', v => edits({ tint: { color: v } })),
      pair(box('contrast', 'How the color goes on', choice([...TINTS], () => first().tint?.mode ?? 'color', v => set({ tint: { mode: v } }))), pct('format_color_fill', 'Amount', 'tintAmount'))] : [],
    l.tint ? minus('Remove the tint', () => set({ tint: null })) : plus('Recolor it', () => set({ tint: {} }))))
  }
  /** Where the picture is cut in nine, in its own pixels. */
  function slicing(): HTMLElement[] {
    const s = () => first().slice ?? SLICE, side = (i: 0 | 1) => first().mediaSize[i] || 100
    const cut = (p: 'left' | 'right' | 'top' | 'bottom', other: typeof p, i: 0 | 1) => box(p[0]!.toUpperCase(), `${cap(p)} edge, in the picture's pixels`,
      number(() => s()[p] * side(i), v => set({ slice: { [p]: Math.min(v / side(i), Math.max(0.998 - s()[other], 0)) } }), { min: 0 }))
    return [pair(cut('left', 'right', 0), cut('right', 'left', 0)), pair(cut('top', 'bottom', 1), cut('bottom', 'top', 1)),
      pair(box('rounded_corner', 'Size of the corners (%)', number(() => s().cornerScale * 100, v => set({ slice: { cornerScale: v / 100 } }), { min: 5, max: 800 })), box('fit_width', 'What the middle does with the room', choice(['stretch', 'tile'], () => s().center, v => set({ slice: { center: v } }))))]
  }
  /** Put back and taken out again at once, since the cut-out is kept. */
  function cutoutField() {
    const i = check(() => first().cutoutOn && !!first().cutout || actions.cutting(), () => actions.cutout(first()))
    refreshers.push(() => { i.disabled = actions.cutting() })
    return field('Remove background', i)
  }
  function sound(): HTMLElement[] {
    const mute = iconButton('volume_off', 'Mute', () => set({ muted: !first().muted }))
    refreshers.push(() => { mute.ariaPressed = String(first().muted) })
    const level = pct('volume_up', 'Volume', 'volume', 1000)
    level.append(mute)
    const find = document.createElement('button')
    find.className = 'wide'
    find.textContent = 'Find the beat'
    find.title = 'Work out its tempo, for the timeline to snap to'
    find.onclick = () => actions.findBeat(first())
    return [l.freezeAt !== null ? box('ac_unit', 'Frozen at (seconds into the clip)', number(() => first().freezeAt ?? 0, v => set({ freezeAt: v }), { min: 0, step: 0.1 }))
      : pair(box('content_cut', 'Starts at (seconds into the clip)', number(() => first().trimStart, v => set({ trimStart: v }), { min: 0, step: 0.1 })), box('speed', 'Speed', number(() => first().speed, v => set({ speed: v }), { min: 0.1, max: 10, step: 0.25 }))), level, ...(l.freezeAt === null ? [find] : [])]
  }
  if (media && !picture) out.push(section('Sound', sound()))
  if (visual) out.push(section('Appearance', [
    pair(pct('opacity', 'Opacity', 'opacity'), num('blur_circular', 'Blur', 'blur', { min: 0 })),
    pair(box('contrast', 'Blend mode', choice([...BLENDS], () => first().blend, v => set({ blend: v }))), boxy ? num('rounded_corner', 'Corner radius', 'cornerRadius', { min: 0 }) : null)]))
  if (one && (l.type === 'rectangle' || l.type === 'ellipse' || l.type === 'path' || l.type === 'frame')) out.push(section('Fill', fillFields(() => cur().fill, f => edits({ fill: f })), diamond('fill')))
  if (one && (l.type === 'rectangle' || l.type === 'ellipse' || l.type === 'frame')) out.push(section('Background blur', [pair(
    box('blur_linear', 'Blur what is behind it', number(() => cur().backgroundBlur, v => {
      // Behind a solid fill there is nothing to be seen, so the first time it is made see-through.
      const f = cur().fill, solid = !cur().backgroundBlur && !app.recording && typeof f === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(f)
      const six = solid ? f.length === 4 ? '#' + [...f.slice(1)].map(c => c + c).join('') : f : ''
      set({ backgroundBlur: v, ...(solid && v ? { fill: six + '66' } : {}) })
    }, { min: 0 }), diamond('backgroundBlur')), null)]))
  if (one && visual) out.push(section(text ? 'Outline' : 'Stroke', l.stroke ? [
    colour(() => { const c = first().stroke?.color ?? '#000000'; return typeof c === 'string' ? c : c.colors[0]! }, v => edits({ stroke: { ...first().stroke, color: v } })),
    pair(box('line_weight', text ? 'Outline width' : 'Stroke width', number(() => first().stroke?.width ?? 0, v => set({ stroke: { ...first().stroke, width: v } }), { min: 0 })),
      text ? null : box('line_end', 'Ends', choice(['butt', 'round', 'square'], () => first().stroke?.cap ?? 'butt', v => set({ stroke: { ...first().stroke, cap: v } }), s => ({ butt: 'Flat', round: 'Round', square: 'Square' })[s]!))),
    ...(one && ['rectangle', 'ellipse', 'path'].includes(l.type) ? [pair(pct('line_start', 'Drawn from', 'drawFrom'), pct('line_end', 'Drawn to', 'drawTo', 1000)),
      pair(box('more_horiz', 'Dash length (0 for a solid line)', number(() => first().stroke?.dash?.[0] ?? 0, v => set({ stroke: { ...first().stroke, dash: v > 0 ? [v, first().stroke?.dash?.[1] ?? v] : null } }), { min: 0 })),
        box('space_bar', 'Gap between dashes', number(() => first().stroke?.dash?.[1] ?? 0, v => set({ stroke: { ...first().stroke, dash: [first().stroke?.dash?.[0] || 10, v] } }), { min: 0 })))] : [])] : [],
    l.stroke ? minus(text ? 'Remove the outline' : 'Remove the stroke', () => set({ stroke: null })) : plus(text ? 'Add an outline' : 'Add a stroke', () => set({ stroke: { color: '#000000', width: 4 } }))))
  if (one && visual) out.push(section('Halftone', l.halftone ? [
    pair(box('grid_on', 'Dot spacing', number(() => first().halftone?.size ?? 8, v => set({ halftone: { size: v } }), { min: 2, max: 200 })),
      box('rotate_right', 'Dots get smaller towards (degrees: 0 right, 90 down, -90 up)', number(() => first().halftone?.angle ?? -90, v => set({ halftone: { angle: v } })))),
    pair(box('gradient', 'How much smaller (%)', number(() => (first().halftone?.fade ?? 0) * 100, v => set({ halftone: { fade: v / 100 } }), { min: 0, max: 100 })),
      box('category', 'Dot shape', choice(['circle', 'square'], () => first().halftone?.shape ?? 'circle', v => set({ halftone: { shape: v } }))))] : [],
    l.halftone ? minus('Remove the halftone', () => set({ halftone: null })) : plus('Draw it as halftone dots', () => set({ halftone: {} }))))
  if (one && visual) out.push(section('Shadow', l.shadow ? [
    colour(() => first().shadow?.color ?? '#000000', v => edits({ shadow: { ...first().shadow, color: v } })),
    pair(...(['x', 'y'] as const).map(p => box(p.toUpperCase(), p === 'x' ? 'Across' : 'Down', number(() => first().shadow?.[p] ?? 0, v => set({ shadow: { ...first().shadow, [p]: v } })))),
      box('blur_circular', 'Shadow blur', number(() => first().shadow?.blur ?? 0, v => set({ shadow: { ...first().shadow, blur: v } }), { min: 0 })))] : [],
    l.shadow ? minus('Remove the shadow', () => set({ shadow: null })) : plus('Add a shadow', () => set({ shadow: {} }))))
  out.push(section('Time', [pair(box('first_page', 'Appears at (seconds)', number(() => first().start, v => set({ start: v }), { min: 0, step: 0.1 })), box('last_page', 'Ends at (seconds)', number(() => layerEnd(first(), boardOf(first().id) ?? board()!), v => set({ end: v }), { min: 0, step: 0.1 })))]))
  return out.filter(x => x !== null)
}
/** Ask the browser for a colour off the screen. */
async function dropper(): Promise<string | null> {
  const Dropper = (window as any).EyeDropper
  if (!Dropper) { toast('This browser cannot pick colors off the screen. Use Chrome or Edge.'); return null }
  return new Dropper().open().then((r: any) => r.sRGBHex, () => null)
}
export const actions = { alike() {}, cutout: (_: Layer) => {}, cutting: () => false, findBeat: (_: Layer) => {}, backdropOf: async (_: Layer): Promise<string | null> => null, duplicate() {}, remove() {}, crop() {}, group() {}, ungroup() {} }

const parentOf = (l: Layer) => l.parent ? boardOf(l.id)?.layers.find(f => f.id === l.parent) : undefined
/** A layout begins as close as it can come to how things already are. */
function lay(f: Layer) {
  const ks = board()!.layers.filter(k => k.parent === f.id && k.type !== 'audio'), c = ks.map(k => now(k).center)
  const spread = (i: 0 | 1) => c.length ? Math.max(...c.map(p => p[i])) - Math.min(...c.map(p => p[i])) : 0
  const i = spread(1) > spread(0) ? 1 : 0, order = ks.toSorted((a, b) => now(a).center[i] - now(b).center[i])
  commit([{ op: 'set', layer: f.id, props: { layout: { flow: i ? 'column' : 'row', hug: ks.length ? 'both' : 'none' } } },
    ...ks.filter(k => k.type === 'text').map(k => ({ op: 'set', layer: k.id, props: { fit: 'width' } })),
    ...(ks.length > 1 ? [{ op: 'place', layers: order.map(k => k.id), in: f.id }, ...order.slice(1).map((k, n) => ({ op: 'place', layers: [k.id], after: order[n]!.id }))] : [])])
}
/** Without it, everything stays where it had put them. */
function unlay(f: Layer) {
  const ks = board()!.layers.filter(k => k.parent === f.id && k.type !== 'audio')
  commit([{ op: 'set', layer: f.id, props: { layout: null, size: now(f).size } }, ...ks.map(k => ({ op: 'set', layer: k.id, time: app.time, props: { center: now(k).center, size: now(k).size } }))])
}

// MARK: the board

function boardPanel(): HTMLElement[] {
  const b = () => board()!
  const write = (p: any) => [{ op: 'board', board: b().id, ...p }]
  const name = document.createElement('input')
  name.onchange = () => { if (name.value.trim()) commit(write({ name: name.value.trim() })) }
  name.onkeydown = e => { if (e.key === 'Enter') name.blur() }
  refreshers.push(() => { if (document.activeElement !== name) name.value = b().name })
  const title = document.createElement('h2'), word = document.createElement('span')
  word.textContent = 'Board'
  title.append(icon('dashboard'), word)
  if (doc()!.boards.length > 1) title.append(iconButton('delete', 'Delete this board', () => { if (confirm(`Delete “${b().name}” and everything on it?`)) commit([{ op: 'deleteBoard', board: b().id }]) }))
  const size = () => Object.entries(PRESETS).find(([, [w, h]]) => w === b().width && h === b().height)?.[0] ?? `${b().width} × ${b().height}`
  return [title,
    section('Setup', [box('title', 'Name', name), pair(box('fit_screen', 'Size', choice(Object.keys(PRESETS), size, v => { commit(write({ preset: v })) })), box('timer', 'Length (seconds)', number(() => b().duration, v => send(write({ duration: v })), { min: 0.1, max: 600, step: 0.5 })))]),
    section('Beat', b().beat ? [pair(box('music_note', 'Beats a minute', number(() => b().beat?.bpm ?? 120, v => send(write({ beat: { ...b().beat, bpm: v } })), { min: 20, max: 400 })),
      box('first_page', 'First beat at (seconds)', number(() => b().beat?.first ?? 0, v => send(write({ beat: { ...b().beat, first: v } })), { min: 0, step: 0.01 })))] : [],
      b().beat ? minus('Remove the beat', () => commit(write({ beat: null }))) : plus('Add a beat for the timeline to snap to', () => commit(write({ beat: { bpm: 120, first: 0 } })))),
    section('Background', fillFields(() => b().background, f => write({ background: f })))]
}
