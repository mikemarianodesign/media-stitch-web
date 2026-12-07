// The panel on the right: properties of what is selected, or of the board.

import { animated, quantize } from '../core/keyframes.ts'
import { BLENDS, PRESETS, layerEnd, type Fill, type Gradient, type Layer, type Prop } from '../core/model.ts'
import { app, board, change, commit, doc, now, preview, selected } from './state.ts'

const panel = document.getElementById('inspector')!
export let fonts: string[] = []
export const setFonts = (f: string[]) => { fonts = f }

const EASE = ['ease', 'linear', 'snap', 'overshoot', 'bounce', 'elastic', 'hold']
const round = (v: number) => Math.round(v * 100) / 100
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/** Fields refresh in place; the panel is only rebuilt when it should hold different fields. */
let refreshers: (() => void)[] = []
let shape = ''

export function inspector() {
  const ls = selected(), b = board()
  if (!b) { panel.replaceChildren(); shape = ''; return }
  const l = ls[0]
  const kind = (f: Fill) => typeof f === 'string' ? 'solid' : `${f.kind}${f.colors.length}`
  const key = app.key && l?.keys.find(k => Math.abs(k.time - app.key!.time) < 0.01)
  const next = JSON.stringify([b.id, ls.map(l => l.id), l && [l.type, kind(now(l).fill), !!l.stroke, !!l.shadow, l.revealStyle, l.freezeAt !== null, animated(l)], l ? 0 : kind(b.background), key && [app.key, Object.keys(key.values)], doc()?.boards.length, fonts.length])
  if (next === shape) { for (const r of refreshers) r(); return }
  shape = next
  refreshers = []
  panel.replaceChildren(...(l ? layerPanel(ls) : boardPanel()))
  for (const r of refreshers) r()
}

// MARK: controls

function section(title: string, ...kids: (HTMLElement | null)[]) {
  const s = document.createElement('section'), h = document.createElement('h3')
  h.textContent = title
  s.append(h, ...kids.filter(k => k !== null))
  return s
}
function field(label: string, control: HTMLElement, extra?: HTMLElement | null) {
  const f = document.createElement('label')
  const s = document.createElement('span')
  s.textContent = label
  f.append(s, control)
  if (extra) f.append(extra)
  return f
}
const pair = (...kids: HTMLElement[]) => { const d = document.createElement('div'); d.className = 'pair'; d.append(...kids); return d }

function number(read: () => number, write: (v: number) => void, o: { min?: number; max?: number; step?: number } = {}) {
  const i = document.createElement('input')
  i.type = 'number'
  i.step = String(o.step ?? 1)
  if (o.min !== undefined) i.min = String(o.min)
  if (o.max !== undefined) i.max = String(o.max)
  i.onchange = () => {
    const v = i.valueAsNumber
    if (Number.isFinite(v) && Math.abs(v - round(read())) > 1e-9) write(Math.min(Math.max(v, o.min ?? -1e6), o.max ?? 1e6))
    i.value = String(round(read()))
  }
  i.onkeydown = e => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = String(round(read())); i.blur() } }
  refreshers.push(() => { if (document.activeElement !== i) i.value = String(round(read())) })
  return i
}
function choice(options: string[], read: () => string, write: (v: string) => void, name: (s: string) => string = cap) {
  const s = document.createElement('select')
  s.onchange = () => { write(s.value); s.blur() }
  refreshers.push(() => {
    const v = read()
    const all = options.includes(v) ? options : [...options, v]
    if (s.options.length !== all.length) s.replaceChildren(...all.map(o => new Option(name(o), o)))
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
function colour(read: () => string, write: (v: string) => any[]) {
  const d = document.createElement('div'), sw = document.createElement('input'), hex = document.createElement('input')
  d.className = 'colour'
  sw.type = 'color'
  const solid = () => { const h = read().replace('#', ''); return '#' + (h.length <= 4 ? [...h.slice(0, 3)].map(c => c + c).join('') : h.slice(0, 6)) }
  const alpha = () => { const h = read().replace('#', ''); return h.length === 8 ? h.slice(6) : h.length === 4 ? h[3]! + h[3]! : '' }
  sw.oninput = () => preview(write(sw.value + alpha()))
  sw.onchange = () => commit(write(sw.value + alpha()))
  hex.onchange = () => {
    if (/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex.value)) commit(write('#' + hex.value.replace('#', '')))
    else hex.value = read()
  }
  hex.onkeydown = e => { if (e.key === 'Enter') hex.blur() }
  hex.spellcheck = false
  hex.ariaLabel = 'Hex'
  refreshers.push(() => { sw.value = solid(); if (document.activeElement !== hex) hex.value = read() })
  d.append(sw, hex)
  return d
}

function fillFields(read: () => Fill, write: (f: Fill) => any[]): HTMLElement[] {
  const f = read(), g = f as Gradient
  const type = field('Type', choice(['solid', 'linear', 'radial'], () => { const f = read(); return typeof f === 'string' ? 'solid' : f.kind ?? 'linear' }, v => {
    const f = read()
    if (v === 'solid') commit(write(typeof f === 'string' ? f : f.colors[0]!))
    else if (typeof f === 'string') commit(write({ colors: [f, v === 'radial' ? '#' + f.replace('#', '').slice(0, 6).padEnd(6, '0') + '00' : '#000000'], angle: 90, kind: v as any }))
    else commit(write({ ...f, kind: v as any }))
  }))
  if (typeof f === 'string') return [type, field('Color', colour(() => { const f = read(); return typeof f === 'string' ? f : f.colors[0]! }, write))]
  const at = (i: number) => (read() as Gradient).colors?.[i] ?? '#000000'
  const stops = g.colors.map((_, i) => field(`Color ${i + 1}`, colour(() => at(i), v => write({ ...(read() as Gradient), colors: (read() as Gradient).colors.map((c, j) => j === i ? v : c) })),
    g.colors.length > 2 ? Object.assign(button('×', () => { const g = read() as Gradient; commit(write({ ...g, stops: undefined, colors: g.colors.filter((_, j) => j !== i) })) }), { title: 'Remove this color', ariaLabel: 'Remove this color' }) : null))
  return [type, ...stops, button('Add color', () => { const g = read() as Gradient; commit(write({ ...g, stops: undefined, colors: [...g.colors, g.colors.at(-1)!] })) }),
    ...(g.kind === 'radial' ? [] : [field('Angle', number(() => (read() as Gradient).angle ?? 90, v => commit(write({ ...(read() as Gradient), angle: v }))))])]
}

// MARK: a layer

function layerPanel(chosen: Layer[]): HTMLElement[] {
  const ids = chosen.map(l => l.id)
  // Found again each time: the document under the panel is replaced on every change.
  const all = () => board()?.layers.filter(l => ids.includes(l.id)) ?? []
  const first = () => all()[0] ?? chosen[0]!
  const cur = () => now(first())
  const edits = (p: any) => all().flatMap(l => change(l, p))
  const set = (p: any) => { commit(edits(p)) }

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
  const num = (label: string, p: Prop, o: any = {}) => field(label, number(() => cur()[p] as number, v => set({ [p]: v }), o), diamond(p))
  const pct = (label: string, p: Prop, max = 100) => field(label, number(() => (cur()[p] as number) * 100, v => set({ [p]: v / 100 }), { min: 0, max, step: 5 }), diamond(p))
  const l = chosen[0]!, one = chosen.length === 1
  const visual = chosen.every(l => l.type !== 'audio'), text = one && l.type === 'text', media = one && (l.type === 'video' || l.type === 'audio')
  const boxy = one && ['rectangle', 'image', 'video'].includes(l.type)
  const out: (HTMLElement | null)[] = []

  const title = document.createElement('h2')
  refreshers.push(() => { title.textContent = one ? first().name : `${all().length} layers` })
  out.push(title)

  const key = app.key && l.keys.find(k => Math.abs(k.time - app.key!.time) < 0.01)
  if (one && key) {
    const k = () => first().keys.find(k => Math.abs(k.time - app.key!.time) < 0.01) ?? key
    const ease = (side: 'in' | 'out') => choice(side === 'in' ? EASE.filter(e => e !== 'hold') : ['ease', 'linear', 'hold'], () => k()[side], v => { commit([{ op: 'easeKey', layer: l.id, time: k().time, [side]: v }]) })
    out.push(section(`Keyframe at ${round(key.time)} s`, pair(field('Arrive', ease('in')), field('Leave', ease('out'))),
      button('Delete keyframe', () => { commit([{ op: 'deleteKey', layer: l.id, time: k().time }]); app.key = null })))
  }

  if (visual) {
    const edge = (p: 'x' | 'y', i: 0 | 1) => field(p.toUpperCase(), number(() => cur().center[i] - cur().size[i] / 2, v => set({ [p]: v })))
    // Wider or taller from the top-left, which is how a number is read.
    const side = (label: string, i: 0 | 1) => field(label, number(() => cur().size[i], v => {
      const c = cur(), size = [...c.size] as [number, number], center = [...c.center] as [number, number]
      center[i] += (v - size[i]) / 2; size[i] = v
      set({ size, center })
    }, { min: 1 }))
    out.push(section('Layout', one ? pair(edge('x', 0), edge('y', 1)) : null, one ? pair(side('W', 0), side('H', 1)) : null,
      one ? pair(field('Position', diamond('center')), field('Size', diamond('size'))) : null,
      num('Rotation', 'rotation'), pct('Scale %', 'scale', 2000)))
  }
  if (text) out.push(section('Text',
    field('Font', choice(fonts, () => first().font, v => set({ font: v }), s => s)),
    pair(field('Weight', choice(['400', '500', '700', '800', '900'], () => String(first().weight), v => set({ weight: Number(v) }))), field('Align', choice(['left', 'center', 'right'], () => first().align, v => set({ align: v })))),
    num('Size', 'fontSize', { min: 4, max: 800 }),
    field('Color', colour(() => cur().textColor, v => edits({ textColor: v })), diamond('textColor')),
    pair(field('Line', number(() => first().lineHeight, v => set({ lineHeight: v }), { min: 0.5, max: 3, step: 0.05 })), field('Spacing', number(() => first().letterSpacing, v => set({ letterSpacing: v }), { min: -20, max: 100 }))),
    field('Reveal', choice(['none', 'fade', 'rise', 'blur', 'pop', 'typewriter'], () => first().revealStyle ?? 'none', v => {
      if (v === 'none') return set({ revealStyle: null })
      // Choosing a reveal should show one, so the first choice also writes the two keys that play it.
      const l = first(), fresh = !animated(l).includes('reveal')
      commit([{ op: 'set', layer: l.id, props: { revealStyle: v } }, ...(fresh ? [{ op: 'animate', layer: l.id, at: l.start, duration: Math.min(0.8, layerEnd(l, board()!) - l.start), from: { reveal: 0 }, to: { reveal: 1 }, easing: 'easeOut' }] : [])])
    })),
    l.revealStyle ? field('By', choice(['word', 'character', 'line'], () => first().revealUnit, v => set({ revealUnit: v }))) : null,
    l.revealStyle ? pct('Revealed %', 'reveal') : null))
  const picture = one && (l.type === 'image' || l.type === 'video')
  if (picture) {
    const b = button('Crop', () => actions.crop())
    refreshers.push(() => { b.textContent = app.cropping ? 'Done cropping' : 'Crop'; b.className = app.cropping ? 'primary' : '' })
    b.title = 'Crop (C, or double-click the picture)'
    out.push(section('Crop', pair(b, button('Reset', () => set({ crop: null }))), field('Animate', diamond('crop'))))
  }
  if (media) out.push(section(l.type === 'video' ? 'Video' : 'Audio',
    l.freezeAt !== null ? field('Frozen at', number(() => first().freezeAt ?? 0, v => set({ freezeAt: v }), { min: 0, step: 0.1 })) : pair(field('From', number(() => first().trimStart, v => set({ trimStart: v }), { min: 0, step: 0.1 })), field('Speed', number(() => first().speed, v => set({ speed: v }), { min: 0.1, max: 10, step: 0.25 }))),
    pct('Volume %', 'volume'), field('Muted', check(() => first().muted, v => set({ muted: v })))))
  if (visual) out.push(section('Look',
    pct('Opacity %', 'opacity'), num('Blur', 'blur', { min: 0 }),
    boxy ? num('Corners', 'cornerRadius', { min: 0 }) : null,
    one && (l.type === 'image' || l.type === 'video') ? field('Sizing', choice(['fill', 'fit'], () => first().sizing, v => set({ sizing: v }))) : null,
    field('Blend', choice([...BLENDS], () => first().blend, v => set({ blend: v })))))
  if (one && (l.type === 'rectangle' || l.type === 'ellipse')) out.push(section('Fill', ...fillFields(() => cur().fill, f => edits({ fill: f })), field('Animate fill', diamond('fill'))))
  if (one && visual && !text) out.push(section('Stroke', field('On', check(() => !!first().stroke, v => set({ stroke: v ? { color: '#000000', width: 4 } : null }))),
    l.stroke ? field('Color', colour(() => first().stroke?.color ?? '#000000', v => edits({ stroke: { ...first().stroke, color: v } }))) : null,
    l.stroke ? field('Width', number(() => first().stroke?.width ?? 0, v => set({ stroke: { ...first().stroke, width: v } }), { min: 0 })) : null))
  if (one && visual) out.push(section('Shadow', field('On', check(() => !!first().shadow, v => set({ shadow: v ? {} : null }))),
    ...(l.shadow ? [field('Color', colour(() => first().shadow?.color ?? '#000000', v => edits({ shadow: { ...first().shadow, color: v } }))),
      pair(...(['x', 'y'] as const).map(p => field(p.toUpperCase(), number(() => first().shadow?.[p] ?? 0, v => set({ shadow: { ...first().shadow, [p]: v } }))))),
      field('Blur', number(() => first().shadow?.blur ?? 0, v => set({ shadow: { ...first().shadow, blur: v } }), { min: 0 }))] : [])))
  out.push(section('Time', pair(field('Start', number(() => first().start, v => set({ start: v }), { min: 0, step: 0.1 })), field('End', number(() => layerEnd(first(), board()!), v => set({ end: v }), { min: 0, step: 0.1 })))))
  out.push(section('Layer',
    pair(button('Bring forward', () => { commit(all().map(l => ({ op: 'order', layer: l.id, to: 'forward' }))) }), button('Send backward', () => { commit(all().map(l => ({ op: 'order', layer: l.id, to: 'backward' }))) })),
    pair(button('Duplicate', () => actions.duplicate()), button('Delete', () => actions.remove()))))
  return out.filter(x => x !== null)
}
export const actions = { duplicate() {}, remove() {}, crop() {} }

// MARK: the board

function boardPanel(): HTMLElement[] {
  const b = () => board()!
  const write = (p: any) => [{ op: 'board', board: b().id, ...p }]
  const name = document.createElement('input')
  name.onchange = () => { if (name.value.trim()) commit(write({ name: name.value.trim() })) }
  name.onkeydown = e => { if (e.key === 'Enter') name.blur() }
  refreshers.push(() => { if (document.activeElement !== name) name.value = b().name })
  const title = document.createElement('h2')
  title.textContent = 'Board'
  const size = () => Object.entries(PRESETS).find(([, [w, h]]) => w === b().width && h === b().height)?.[0] ?? `${b().width} × ${b().height}`
  const out = [title,
    section('Setup', field('Name', name), field('Size', choice(Object.keys(PRESETS), size, v => { commit(write({ preset: v })) })), field('Length (s)', number(() => b().duration, v => { commit(write({ duration: v })) }, { min: 0.1, max: 600, step: 0.5 }))),
    section('Background', ...fillFields(() => b().background, f => write({ background: f })))]
  if (doc()!.boards.length > 1) out.push(section('Board', button('Delete board', () => { if (confirm(`Delete “${b().name}” and everything on it?`)) commit([{ op: 'deleteBoard', board: b().id }]) })))
  return out
}
