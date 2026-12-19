// Small pieces the dialogs share.

import { icon } from './icons.ts'

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}
export function button(text: string, name: string, run: () => void): HTMLButtonElement {
  return el('button', { type: 'button', onclick: run }, ...(name ? [icon(name)] : []), text)
}

/** A modal covers everything else, so what has to show over it is put inside the topmost one. */
export const topmost = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1)

let toastTimer = 0
export function toast(text: string, stay = false) {
  const t = $('toast'), home = topmost() ?? $('stage')
  if (t.parentElement !== home) home.append(t)
  t.textContent = text; t.hidden = false
  clearTimeout(toastTimer)
  if (!stay) toastTimer = window.setTimeout(() => { t.hidden = true }, 4000)
}
/**
 * What is still on its way (fonts, a video's first frames), shown on the canvas while it is. Only after a
 * moment, so what comes at once never flashes up. Returns what it was given.
 */
const waiting = new Map<string, number>()
let busyTimer = 0
export function busy<T>(what: string, p: Promise<T>): Promise<T> {
  waiting.set(what, (waiting.get(what) ?? 0) + 1)
  showBusy()
  const done = () => { const n = (waiting.get(what) ?? 1) - 1; if (n) waiting.set(what, n); else waiting.delete(what); showBusy() }
  p.then(done, done)
  return p
}
function showBusy() {
  const b = $('busy')
  clearTimeout(busyTimer)
  if (!waiting.size) { b.hidden = true; return }
  const say = () => { b.querySelector('span')!.textContent = [...waiting.keys()].join(' · ') + '…'; b.hidden = false }
  if (b.hidden) busyTimer = window.setTimeout(say, 300); else say()
}
/** Run something that may fail, and say so if it does. */
export const attempt = async (f: () => unknown) => { try { await f() } catch (e) { toast((e as Error).message) } }

function modal(build: (d: HTMLDialogElement, done: (v: string | null) => void) => void): Promise<string | null> {
  return new Promise(resolve => {
    const d = el('dialog')
    let answer: string | null = null
    build(d, v => { answer = v; d.close() })
    // The toast may be in here.
    d.onclose = () => { if (d.contains($('toast'))) $('stage').append($('toast')); d.remove(); resolve(answer) }
    document.body.append(d)
    d.showModal()
  })
}
export const confirm = (title: string, message: string, yes: string) => modal((d, done) => {
  const go = el('button', { className: 'danger', textContent: yes, onclick: () => done('yes') })
  d.append(el('h2', { textContent: title }), el('p', { textContent: message }), el('menu', {}, button('Cancel', '', () => done(null)), go))
  go.autofocus = true
}).then(v => v === 'yes')
export const ask = (title: string, value: string, yes: string) => modal((d, done) => {
  const input = el('input', { value, required: true, autocomplete: 'off', ariaLabel: title })
  const form = el('form', { onsubmit: e => { e.preventDefault(); done(input.value.trim()) } }, el('h2', { textContent: title }), input, el('menu', {}, button('Cancel', '', () => done(null)), el('button', { className: 'primary', textContent: yes })))
  d.append(form)
  requestAnimationFrame(() => input.select())
})

/** A menu under a button. */
export function menu(under: HTMLElement, items: ([name: string, text: string, run: () => void, danger?: boolean] | null)[]) {
  document.querySelector('.menu')?.remove()
  const m = el('div', { className: 'menu', role: 'menu' })
  const close = () => { m.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true); under.ariaExpanded = 'false' }
  const away = (e: Event) => { if (!m.contains(e.target as Node)) { close(); if (under.contains(e.target as Node)) swallow() } }
  // Pressing the button again closes the menu, and must not open it anew.
  const swallow = () => under.addEventListener('click', e => e.stopImmediatePropagation(), { capture: true, once: true })
  const key = (e: KeyboardEvent) => {
    const all = [...m.querySelectorAll('button')], at = all.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') { e.preventDefault(); close(); under.focus() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]!.focus() }
    else if (e.key === 'Tab') close()
  }
  for (const i of items) m.append(i ? el('button', { type: 'button', role: 'menuitem', className: i[3] ? 'bad' : '', onclick: () => { close(); i[2]() } }, icon(i[0]), i[1]) : el('hr'))
  ;(topmost() ?? document.body).append(m)
  const r = under.getBoundingClientRect(), s = m.getBoundingClientRect()
  m.style.left = Math.max(Math.min(r.right - s.width, innerWidth - s.width - 8), 8) + 'px'
  m.style.top = (r.bottom + 4 + s.height < innerHeight ? r.bottom + 4 : Math.max(r.top - 4 - s.height, 8)) + 'px'
  under.ariaExpanded = 'true'
  addEventListener('pointerdown', away, true)
  addEventListener('keydown', key, true)
  m.querySelector('button')?.focus()
}

export function size(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB']
  let i = 0
  while (bytes >= 999.5 && i < 3) { bytes /= 1000; i++ }
  return `${bytes < 10 && i > 1 ? bytes.toFixed(1) : Math.round(bytes)} ${units[i]}`
}
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export function ago(when: string | number): string {
  const t = new Date(when), s = (Date.now() - t.getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return relative.format(-Math.floor(s / 60), 'minute')
  if (s < 86400) return relative.format(-Math.floor(s / 3600), 'hour')
  if (s < 7 * 86400) return relative.format(-Math.floor(s / 86400), 'day')
  return t.toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })
}
export const finder = /Mac/.test(navigator.platform) ? 'Show in Finder' : 'Show in folder'
export const bin = /Mac|Linux/.test(navigator.platform) ? 'Trash' : 'Recycle Bin'
