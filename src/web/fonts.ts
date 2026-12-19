// Fonts: loading the ones in use, and the panel for choosing one.

import { CATEGORIES, GOOGLE, findFonts, google } from '../core/google.ts'
import type { Board } from '../core/model.ts'
import type { Renderer } from '../render/skia.ts'
import { icon } from './icons.ts'
import { doc, post } from './state.ts'
import { busy, el, toast } from './ui.ts'

export interface Font { family: string; weight: number; url: string; file?: string }
/** The fonts that are on this computer, with their weights. */
export let here = new Map<string, number[]>()
export const weightsOf = (family: string): number[] => here.get(family) ?? google.get(family)?.weights ?? [400, 700]

let renderer: Renderer
const held = new Set<string>()
/** Every font the server has. Only those in use are loaded: there can be hundreds (44 MB), and a phone fetched them all to open one file. */
let list: Font[] = []
/** Inter is what anything falls back to, so it is always there. */
const ALWAYS = 'Inter'

async function load(fonts: Font[]) {
  // A font picked up halfway would be drawn in whatever weight came first.
  await Promise.all(fonts.filter(f => !held.has(f.url)).map(async f => {
    held.add(f.url)
    try {
      const data = await (await fetch(f.url)).arrayBuffer()
      // Twice: for the canvas, and for the box you type into.
      document.fonts.add(await new FontFace(f.family, data.slice(0), { weight: String(f.weight) }).load())
      renderer.addFont(f.family, data)
    } catch (e) { held.delete(f.url); console.warn(`Could not load ${f.family}`, e) }
  }))
}
/** Load these families, every weight the server has of each. */
const loadFamilies = (families: Set<string>) => load(list.filter(f => families.has(f.family)))

/** What fonts there are, and the ones in use loaded: the families already loaded (new weights may have come), Inter, and `also`. */
export async function loadFonts(to: Renderer = renderer, also: string[] = []): Promise<Font[]> {
  renderer = to
  list = await (await fetch('/api/fonts')).json()
  here = new Map()
  for (const f of list) here.set(f.family, [...here.get(f.family) ?? [], f.weight].sort((a, b) => a - b))
  await loadFamilies(new Set([ALWAYS, ...renderer.families, ...also]))
  return list
}

const coming = new Map<string, Promise<void>>(), failed = new Map<string, number>()
/** Have a family: loaded from the server if it has it, else fetched from Google first. */
export function have(family: string): Promise<void> {
  if (renderer.families.has(family)) return Promise.resolve()
  const was = coming.get(family)
  if (was) return was
  let p: Promise<void>
  if (here.has(family)) p = busy('Loading fonts', loadFamilies(new Set([family])))
  else if (google.has(family)) {
    toast(`Getting ${family}…`, true)
    p = busy('Loading fonts', post('/api/google', { family }).then(() => loadFonts(renderer, [family]))).then(() => { toast(`Got ${family}`) })
  } else return Promise.resolve()
  p = p.finally(() => coming.delete(family))
  coming.set(family, p)
  return p
}
/** Have every font some boards use. One that cannot be had is drawn in Inter, and tried again later. */
export async function haveAll(boards: Board[]): Promise<boolean> {
  const missing = [...new Set(boards.flatMap(b => b.layers).filter(l => l.type === 'text').map(l => l.font))]
    .filter(f => !renderer.families.has(f) && (here.has(f) || google.has(f)) && Date.now() - (failed.get(f) ?? 0) > 30_000)
  await Promise.all(missing.map(f => have(f).catch(e => { failed.set(f, Date.now()); toast(e.message) })))
  return missing.length > 0
}

// MARK: choosing

/** How a name looks in its own font. Only the letters of the name are fetched, and under another name, so it is never mistaken for the font itself. */
const seen = new Map<string, Promise<string>>()
function sample(family: string): Promise<string> {
  let p = seen.get(family)
  if (!p) {
    // An icon font has no letters to show its name in.
    const f = google.get(family)
    // One that is only on this computer is loaded to show it: there is no Google sample of it.
    p = !f && here.has(family) ? loadFamilies(new Set([family])).then(() => family)
      : renderer.families.has(family) || f?.category === 'Icons' ? Promise.resolve(f?.category === 'Icons' ? 'Inter' : family) : (async () => {
      const css = await (await fetch(`https://fonts.googleapis.com/css2?${new URLSearchParams({ family: f?.from?.family ?? family, text: family })}`)).text()
      const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/.exec(css)?.[1]
      if (!url) throw new Error('no sample')
      const name = `sample ${family}`
      document.fonts.add(await new FontFace(name, `url(${url})`).load())
      return name
    })()
    p.catch(() => seen.delete(family))
    seen.set(family, p)
  }
  return p
}

let close = () => {}
export const closeFonts = () => close()

export function chooseFont(under: HTMLElement, current: string, pick: (family: string) => void) {
  close()
  const find = el('input', { placeholder: 'Find a font', ariaLabel: 'Find a font', autocomplete: 'off', spellcheck: false })
  const kinds = el('select', { ariaLabel: 'Kind' }, new Option('All kinds', ''), ...CATEGORIES.map(c => new Option(c === 'Monospace' ? 'Mono' : c, c)))
  const list = el('div', { className: 'fontlist', role: 'listbox', ariaLabel: 'Fonts' })
  const box = el('div', { className: 'box find' }, icon('search'), find)
  const panel = el('div', { className: 'fontpanel' }, el('div', { className: 'line' }, box, kinds), list)
  let rows: HTMLElement[] = [], at = -1

  // A name is drawn in its own font once it has been in sight for a moment.
  const waiting = new Map<Element, number>()
  const eye = new IntersectionObserver(es => {
    for (const { target, isIntersecting } of es) {
      clearTimeout(waiting.get(target))
      if (isIntersecting) waiting.set(target, window.setTimeout(() => {
        eye.unobserve(target)
        const row = target as HTMLElement
        sample(row.dataset.family!).then(f => { row.style.fontFamily = `"${f}"`; row.classList.add('drawn') }, () => {})
      }, 120))
    }
  }, { root: list })

  const light = (i: number, show = true) => {
    rows[at]?.classList.remove('at')
    at = Math.max(0, Math.min(i, rows.length - 1))
    rows[at]?.classList.add('at')
    if (show) rows[at]?.scrollIntoView({ block: 'nearest' })
  }
  const fill = () => {
    const q = find.value.trim(), kind = kinds.value
    const used = [...new Set((doc()?.boards ?? []).flatMap(b => b.layers).filter(l => l.type === 'text').map(l => l.font))]
    const ok = (f: string) => !kind || google.get(f)?.category === kind
    const groups: [string, string[]][] = []
    const taken = new Set<string>()
    const add = (title: string, fs: string[]) => {
      const left = findFonts(fs.filter(f => !taken.has(f) && ok(f)).map(family => ({ family })), q).map(f => f.family)
      for (const f of left) taken.add(f)
      if (left.length) groups.push([title, left])
    }
    add('In this file', used)
    add('On this computer', [...here.keys()].sort())
    add('Google Fonts, popular first', GOOGLE.map(f => f.family))
    eye.disconnect()
    rows = []
    list.replaceChildren(...groups.flatMap(([title, fs]) => [el('h4', { textContent: title }), ...fs.map(family => {
      const r = el('button', { type: 'button', role: 'option', tabIndex: -1, ariaSelected: String(family === current) }, el('span', { textContent: family }), ...(family === current ? [icon('check')] : []))
      r.dataset.family = family
      r.onclick = () => done(family)
      rows.push(r)
      eye.observe(r)
      return r
    })]))
    if (!rows.length) list.append(el('p', { textContent: 'No fonts match.' }))
    list.scrollTop = 0
    at = -1
    const i = rows.findIndex(r => r.dataset.family === current)
    if (q) light(0)
    else if (i >= 0) light(i)
  }
  const done = (family: string) => { close(); if (family !== current) pick(family) }
  const away = (e: Event) => {
    if (panel.contains(e.target as Node)) return
    close()
    // Pressing the button again closes it, and must not open it anew.
    if (under.contains(e.target as Node)) under.addEventListener('click', e => e.stopImmediatePropagation(), { capture: true, once: true })
  }
  panel.onkeydown = e => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close(); under.focus() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (e.target === kinds) return; e.preventDefault(); light(at + (e.key === 'ArrowDown' ? 1 : -1)) }
    else if (e.key === 'Enter' && e.target === find) { e.preventDefault(); const f = rows[at]?.dataset.family; if (f) done(f) }
  }
  list.onpointermove = e => { const r = (e.target as Element).closest('button'); if (r) light(rows.indexOf(r), false) }
  find.oninput = kinds.onchange = fill
  close = () => {
    close = () => {}
    eye.disconnect()
    for (const t of waiting.values()) clearTimeout(t)
    removeEventListener('pointerdown', away, true)
    removeEventListener('resize', closeFonts)
    panel.remove()
  }
  document.body.append(panel)
  const r = under.getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight
  // Beside the inspector, so the words being changed can be seen.
  panel.style.left = Math.max(r.left - w - 46, 8) + 'px'
  panel.style.top = Math.max(Math.min(r.top - 8, innerHeight - h - 12), 56) + 'px'
  fill()
  addEventListener('pointerdown', away, true)
  addEventListener('resize', closeFonts)
  find.focus({ preventScroll: true })
}
