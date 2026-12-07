// The Files screen: everything in the files folder.

import { PRESETS } from '../core/model.ts'
import { icon, iconButton } from './icons.ts'
import { app, post } from './state.ts'
import { $, ago, ask, attempt, bin, confirm, el, finder, menu, size, toast } from './ui.ts'

interface Export { name: string; size: number; modified: string }
interface File { name: string; modified: string; width: number; height: number; duration: number; size: number; unused: number; exports: Export[]; thumbnail: number | null }

const screen = $<HTMLDialogElement>('browser'), grid = $('filegrid'), find = $<HTMLInputElement>('findfile')
let files: File[] = []
/** A file of ours being given this name, which is not someone opening another. */
let renaming = ''
let picture: (name: string) => Promise<string>
const act = (m: object) => post('/api/manage', m)

export function startFiles(thumbnail: (name: string) => Promise<string>, settings: () => void) {
  picture = thumbnail
  $('browse').onclick = showFiles
  $('closefiles').onclick = () => screen.close()
  screen.addEventListener('close', () => {
    if (screen.contains($('toast'))) $('stage').append($('toast'))
    // With no file there is nothing to go back to.
    if (!app.project) showFiles()
  })
  screen.onkeydown = e => {
    if (e.key === 'Escape' && !app.project && e.target !== find) e.preventDefault()
    if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); settings() }
  }
  find.oninput = draw
}

export function showFiles() {
  if (!screen.open) { find.value = ''; files = []; grid.replaceChildren(); $('closefiles').hidden = !app.project; screen.showModal(); $('browsetitle').focus() }
  refresh()
}
/** Something changed. */
let timer = 0
export function filesChanged(opened: boolean) {
  if (!app.project) return showFiles()
  if (opened && app.project !== renaming) { screen.close() }
  if (opened) renaming = ''
  if (screen.open) { clearTimeout(timer); timer = window.setTimeout(refresh, 600) }
}

let asked = 0
async function refresh() {
  const mine = ++asked
  await attempt(async () => {
    const r = await (await fetch('/api/browse')).json()
    if (r.error) throw new Error(r.error)
    if (mine !== asked) return
    files = r.files
    draw()
    // Pictures that are missing, or from before the last change. Drawn here, and kept.
    for (const f of files.filter(f => f.thumbnail === null && f.width)) {
      if (mine !== asked || !screen.open) return
      try { await act({ do: 'thumbnail', name: f.name, data: await picture(f.name) }) } catch { continue }
      f.thumbnail = Date.now()
      card(f.name)?.querySelector('.thumb > :is(.icon, img)')?.replaceWith(image(f))
    }
  })
}

const card = (name: string) => [...grid.children].find(c => (c as HTMLElement).dataset.name === name)
const image = (f: File) => el('img', { src: `/thumbnails/${encodeURIComponent(f.name)}?${f.thumbnail}`, alt: '', draggable: false })

function draw() {
  const words = find.value.trim().toLowerCase(), shown = files.filter(f => f.name.toLowerCase().includes(words))
  $('closefiles').hidden = !app.project
  // Focus would be lost with the card it was on.
  const on = (document.activeElement?.closest('.card') as HTMLElement | null)?.dataset.name
  grid.replaceChildren(...shown.map(make))
  if (!shown.length) grid.append(el('p', { className: 'none', textContent: files.length ? 'No files match.' : 'No files yet. Press New file, or ask your agent to make something.' }))
  if (on) card(on)?.querySelector<HTMLElement>('.open')?.focus()
}

function make(f: File): HTMLElement {
  const shape = Object.entries(PRESETS).find(([, [w, h]]) => w === f.width && h === f.height)?.[0] ?? `${f.width}×${f.height}`
  const thumb = el('span', { className: 'thumb' }, f.thumbnail === null ? icon('movie') : image(f))
  const facts = [f.width ? `${shape} · ${Math.round(f.duration * 10) / 10} s · ${size(f.size)}` : 'Cannot be read', `Edited ${ago(f.modified)}`]
  const go = el('button', { className: 'open', type: 'button', disabled: !f.width, onclick: () => open(f) }, thumb, el('b', { textContent: f.name }), ...facts.map(t => el('small', { textContent: t })))
  const more = iconButton('more_vert', `More for ${f.name}`, () => options(f, more))
  more.ariaHasPopup = 'menu'
  const c = el('div', { className: f.name === app.project ? 'card current' : 'card' }, go, more)
  c.dataset.name = f.name
  c.oncontextmenu = e => { e.preventDefault(); options(f, more) }
  if (f.name === app.project) thumb.append(el('span', { className: 'badge', textContent: 'Open' }))
  if (f.exports.length) c.append(el('button', { className: 'made', type: 'button', onclick: () => exports(f) }, icon('movie'), `${f.exports.length} export${f.exports.length === 1 ? '' : 's'}`))
  return c
}

function open(f: File) {
  if (f.name === app.project) return screen.close()
  attempt(() => post('/api/open', { name: f.name }))
}

function options(f: File, under: HTMLElement) {
  menu(under, [
    ['folder_open', 'Open', () => open(f)],
    ['edit', 'Rename…', () => rename(f)],
    ['content_copy', 'Duplicate', () => attempt(async () => { const r = await act({ do: 'duplicate', name: f.name }); await refresh(); toast(`Made ${r.name}`) })],
    null,
    ['search', finder, () => attempt(() => act({ do: 'reveal', name: f.name }))],
    ...(f.exports.length ? [['movie', 'Exports…', () => exports(f)] as [string, string, () => void]] : []),
    ...(f.unused ? [['cleaning_services', `Clean up ${size(f.unused)}…`, () => cleanUp(f)] as [string, string, () => void]] : []),
    null,
    ['delete', `Move to ${bin}…`, () => remove(f), true],
  ])
}

async function rename(f: File) {
  const to = await ask('Rename', f.name, 'Rename')
  if (!to || to === f.name) return
  await attempt(async () => {
    if (f.name === app.project) renaming = to
    try { await act({ do: 'rename', name: f.name, to }) } catch (e) { renaming = ''; throw e }
    await refresh()
  })
}
async function remove(f: File) {
  const n = f.exports.length
  if (!await confirm(`Move “${f.name}” to the ${bin}?`, `Its pictures and videos${n ? ` and ${n === 1 ? 'its export' : `its ${n} exports`}` : ''} go with it. You can get it back from the ${bin}.`, `Move to ${bin}`)) return
  await attempt(async () => { await act({ do: 'trash', name: f.name }); await refresh(); toast(`Moved ${f.name} to the ${bin}`) })
}
async function cleanUp(f: File) {
  if (!await confirm(`Clean up “${f.name}”?`, `${size(f.unused)} of pictures, video and sound in this file isn't on any board. It goes to the ${bin}; what you made doesn't change.`, 'Clean up')) return
  await attempt(async () => { const r = await act({ do: 'cleanUp', name: f.name }); await refresh(); toast(`Moved ${size(r.size)} to the ${bin}`) })
}

const still = (name: string) => !name.endsWith('.mp4')
function exports(f: File) {
  const d = el('dialog', { className: 'wide' }), list = el('div', { className: 'list' })
  const fill = () => list.replaceChildren(...f.exports.map(e => {
    const url = `/exports/${encodeURIComponent(f.name)}/${encodeURIComponent(e.name)}`
    return el('div', {}, icon(still(e.name) ? 'image' : 'movie'), el('span', {}, el('b', { textContent: e.name }), el('small', { textContent: `${size(e.size)} · ${ago(e.modified)}` })),
      iconButton(still(e.name) ? 'visibility' : 'play_circle', still(e.name) ? 'Look' : 'Play', () => watch(url)),
      iconButton('folder_open', finder, () => attempt(() => act({ do: 'reveal', name: f.name, export: e.name }))),
      iconButton('delete', `Move to ${bin}`, () => attempt(async () => {
        await act({ do: 'trashExport', name: f.name, export: e.name })
        f.exports = f.exports.filter(x => x !== e)
        toast(`Moved ${e.name} to the ${bin}`)
        f.exports.length ? fill() : d.close()
      })))
  }))
  /** A name may be used again for a newer video, so it is never taken from the browser's memory. */
  const watch = (url: string) => {
    const p = el('dialog', { className: 'player' }, still(url) ? el('img', { src: `${url}?${Date.now()}`, alt: '' }) : el('video', { src: `${url}?${Date.now()}`, controls: true, autoplay: true }))
    p.onclick = e => { if (e.target === p) p.close() }
    p.onclose = () => p.remove()
    document.body.append(p)
    p.showModal()
  }
  fill()
  d.append(el('h2', { textContent: `Exports of ${f.name}` }), list, el('menu', {}, el('button', { textContent: 'Done', className: 'primary', onclick: () => d.close() })))
  d.onclose = () => { if (d.contains($('toast'))) screen.append($('toast')); d.remove(); refresh() }
  document.body.append(d)
  d.showModal()
}
