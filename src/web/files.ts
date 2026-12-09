// The Files screen: everything in the files folder. Projects are folders of files, shown first; a file in one is named "Project/File".

import { PRESETS } from '../core/model.ts'
import { icon, iconButton } from './icons.ts'
import { app, post } from './state.ts'
import { $, ago, ask, attempt, bin, confirm, el, finder, menu, size, toast } from './ui.ts'

interface Export { name: string; size: number; modified: string }
interface Project { name: string; files: number; modified: string }
interface File { name: string; project: string | null; modified: string; width: number; height: number; duration: number; size: number; unused: number; exports: Export[]; thumbnail: number | null; downloading?: string }

const screen = $<HTMLDialogElement>('browser'), grid = $('filegrid'), find = $<HTMLInputElement>('findfile')
let files: File[] = [], projects: Project[] = [], again: ReturnType<typeof setTimeout> | undefined
/** The project being looked in; null at the top. */
let here: string | null = null
/** What a new file is made in: the project on screen, or else the one the open file is in. */
export const newFileProject = () => screen.open ? here : app.project.includes('/') ? app.project.split('/')[0]! : null
const leaf = (name: string) => name.slice(name.indexOf('/') + 1)
const DRAG = 'application/x-media-stitch-file'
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
  $('newproject').onclick = newProject
}

function go(to: string | null) { here = to; find.value = ''; draw(); $('browsetitle').focus() }

async function newProject() {
  const name = await ask('New project', '', 'Make')
  if (!name) return
  await attempt(async () => { const r = await act({ do: 'newProject', project: name }); await refresh(); go(r.name) })
}

/** Somewhere a dragged file can be let go of, to move it there. */
function dropsFiles(target: HTMLElement, project: string | null) {
  target.ondragover = e => { if (e.dataTransfer?.types.includes(DRAG)) { e.preventDefault(); target.classList.add('drop') } }
  target.ondragleave = () => target.classList.remove('drop')
  target.ondrop = e => {
    target.classList.remove('drop')
    const name = e.dataTransfer?.getData(DRAG)
    if (name) { e.preventDefault(); moveTo(name, project) }
  }
}
function moveTo(name: string, project: string | null) {
  if ((name.includes('/') ? name.split('/')[0] : null) === project) return
  attempt(async () => {
    if (name === app.project) renaming = 'moving'
    const r = await act({ do: 'move', name, project })
    await refresh()
    toast(project ? `Moved ${leaf(r.name)} to ${project}` : `Moved ${leaf(r.name)} out of its project`)
  })
}

export function showFiles() {
  if (!screen.open) { find.value = ''; files = []; projects = []; here = newFileProject(); grid.replaceChildren(); $('closefiles').hidden = !app.project; screen.showModal(); $('browsetitle').focus() }
  refresh()
}
/** Something changed. */
let timer = 0
export function filesChanged(opened: boolean) {
  if (!app.project) return showFiles()
  if (opened && app.project !== renaming && renaming !== 'moving') { screen.close() }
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
    files = r.files; projects = r.projects
    if (here && !projects.some(p => p.name === here)) here = null
    draw()
    // A file coming back from the cloud is looked for again until it is here.
    clearTimeout(again)
    if (files.some(f => f.downloading)) again = setTimeout(() => { if (screen.open) refresh() }, 3000)
    // Pictures that are missing, or from before the last change. Drawn here, and kept.
    for (const f of files.filter(f => f.thumbnail === null && f.width)) {
      if (mine !== asked || !screen.open) return
      try { await act({ do: 'thumbnail', name: f.name, data: await picture(f.name) }) } catch { continue }
      f.thumbnail = Date.now()
      card(f.name)?.querySelector('.thumb > :is(.icon, img)')?.replaceWith(image(f))
      if (f.project && !here) { const p = projects.find(p => p.name === f.project); const c = card('project:' + f.project); if (p && c) c.replaceWith(folder(p)) }
    }
  })
}

const card = (name: string) => [...grid.children].find(c => (c as HTMLElement).dataset.name === name)
const image = (f: File) => el('img', { src: `/thumbnails/${encodeURIComponent(f.name)}?${f.thumbnail}`, alt: '', draggable: false })

function draw() {
  // Finding looks everywhere; otherwise it is the projects and loose files at the top, or one project's files.
  const words = find.value.trim().toLowerCase()
  const shown = words ? files.filter(f => f.name.toLowerCase().includes(words)) : files.filter(f => f.project === here)
  const folders = words || here ? [] : projects
  $('closefiles').hidden = !app.project
  $('newproject').hidden = !!here
  title()
  // Focus would be lost with the card it was on.
  const on = (document.activeElement?.closest('.card') as HTMLElement | null)?.dataset.name
  grid.replaceChildren(...folders.map(folder), ...shown.map(make))
  if (!shown.length && !folders.length) grid.append(el('p', { className: 'none', textContent: words ? 'No files match.' : here ? 'No files in this project yet. Press New file, or drag one here from Files.' : 'No files yet. Press New file, or ask your agent to make something.' }))
  if (on) card(on)?.querySelector<HTMLElement>('.open')?.focus()
}

/** Files, or Files › the project, where Files takes you back up and takes a file dropped on it. */
function title() {
  const t = $('browsetitle')
  if (!here) { t.replaceChildren('Files'); return }
  const up = el('button', { type: 'button', className: 'crumb', textContent: 'Files', title: 'All files', onclick: () => go(null) })
  dropsFiles(up, null)
  t.replaceChildren(up, el('span', { className: 'sep', textContent: '›' }), here)
}

function folder(p: Project): HTMLElement {
  // Up to four of what is in it, so a project is known by its work rather than by an icon.
  const inside = files.filter(f => f.project === p.name && f.thumbnail !== null).slice(0, 4)
  const thumb = el('span', { className: 'thumb folder' }, ...(inside.length ? inside.map(image) : [icon('folder_open')]))
  const go_ = el('button', { className: 'open', type: 'button', onclick: () => go(p.name) }, thumb, el('b', { textContent: p.name }),
    el('small', { textContent: `${p.files} file${p.files === 1 ? '' : 's'}` }), el('small', { textContent: p.files ? `Edited ${ago(p.modified)}` : 'Empty' }))
  const more = iconButton('more_vert', `More for ${p.name}`, () => projectOptions(p, more))
  more.ariaHasPopup = 'menu'
  const c = el('div', { className: 'card project' }, go_, more)
  c.dataset.name = 'project:' + p.name
  c.oncontextmenu = e => { e.preventDefault(); projectOptions(p, more) }
  dropsFiles(c, p.name)
  return c
}

function projectOptions(p: Project, under: HTMLElement) {
  menu(under, [
    ['folder_open', 'Open', () => go(p.name)],
    ['edit', 'Rename…', async () => {
      const to = await ask('Rename project', p.name, 'Rename')
      if (!to || to === p.name) return
      await attempt(async () => { renaming = 'moving'; await act({ do: 'renameProject', project: p.name, to }); await refresh() })
    }],
    null,
    ['search', finder, () => attempt(() => act({ do: 'revealProject', project: p.name }))],
    ...(p.files ? [] : [null, ['delete', `Move to ${bin}`, () => attempt(async () => { await act({ do: 'trashProject', project: p.name }); await refresh(); toast(`Moved ${p.name} to the ${bin}`) }), true] as [string, string, () => void, boolean]]),
  ])
}

/** Where a file can go: any other project, or out of the one it is in. */
function moveMenu(f: File, under: HTMLElement) {
  menu(under, [
    ...projects.filter(p => p.name !== f.project).map(p => ['folder_open', p.name, () => moveTo(f.name, p.name)] as [string, string, () => void]),
    ...(f.project ? [['first_page', 'Out of the project', () => moveTo(f.name, null)] as [string, string, () => void]] : []),
    null,
    ['add', 'New project…', async () => {
      const name = await ask('New project', '', 'Make and move')
      if (!name) return
      await attempt(async () => { const r = await act({ do: 'newProject', project: name }); moveTo(f.name, r.name) })
    }],
  ])
}

function make(f: File): HTMLElement {
  const shape = Object.entries(PRESETS).find(([, [w, h]]) => w === f.width && h === f.height)?.[0] ?? `${f.width}×${f.height}`
  const thumb = el('span', { className: f.downloading ? 'thumb coming' : 'thumb' }, f.downloading ? icon('download') : f.thumbnail === null ? icon('movie') : image(f))
  const facts = [f.downloading ? `Downloading from ${f.downloading}…` : f.width ? `${shape} · ${Math.round(f.duration * 10) / 10} s · ${size(f.size)}` : 'Cannot be read', `Edited ${ago(f.modified)}`]
  // Found from anywhere, a file says which project it is in.
  if (f.project && f.project !== here) facts.unshift(f.project)
  const go = el('button', { className: 'open', type: 'button', disabled: !f.width && !f.downloading, onclick: () => open(f) }, thumb, el('b', { textContent: leaf(f.name) }), ...facts.map(t => el('small', { textContent: t })))
  const more = iconButton('more_vert', `More for ${leaf(f.name)}`, () => options(f, more))
  more.ariaHasPopup = 'menu'
  const c = el('div', { className: f.name === app.project ? 'card current' : 'card' }, go, more)
  c.dataset.name = f.name
  c.draggable = true
  c.ondragstart = e => { e.dataTransfer!.setData(DRAG, f.name); e.dataTransfer!.effectAllowed = 'move' }
  c.oncontextmenu = e => { e.preventDefault(); options(f, more) }
  if (f.name === app.project) thumb.append(el('span', { className: 'badge', textContent: 'Open' }))
  if (f.exports.length) c.append(el('button', { className: 'made', type: 'button', onclick: () => exports(f) }, icon('movie'), `${f.exports.length} export${f.exports.length === 1 ? '' : 's'}`))
  return c
}

function open(f: File) {
  if (f.name === app.project) return screen.close()
  if (f.downloading) toast(`Downloading ${leaf(f.name)} from ${f.downloading}…`, true)
  attempt(() => post('/api/open', { name: f.name }))
}

function options(f: File, under: HTMLElement) {
  menu(under, [
    ['folder_open', 'Open', () => open(f)],
    ['edit', 'Rename…', () => rename(f)],
    ['folder_open', 'Move to…', () => moveMenu(f, under)],
    ['content_copy', 'Duplicate', () => attempt(async () => { const r = await act({ do: 'duplicate', name: f.name }); await refresh(); toast(`Made ${leaf(r.name)}`) })],
    null,
    ['search', finder, () => attempt(() => act({ do: 'reveal', name: f.name }))],
    ...(f.exports.length ? [['movie', 'Exports…', () => exports(f)] as [string, string, () => void]] : []),
    ...(f.unused ? [['cleaning_services', `Clean up ${size(f.unused)}…`, () => cleanUp(f)] as [string, string, () => void]] : []),
    null,
    ['delete', `Move to ${bin}…`, () => remove(f), true],
  ])
}

async function rename(f: File) {
  const to = await ask('Rename', leaf(f.name), 'Rename')
  if (!to || to === leaf(f.name)) return
  await attempt(async () => {
    if (f.name === app.project) renaming = f.project ? `${f.project}/${to}` : to
    try { await act({ do: 'rename', name: f.name, to }) } catch (e) { renaming = ''; throw e }
    await refresh()
  })
}
async function remove(f: File) {
  const n = f.exports.length
  if (!await confirm(`Move “${leaf(f.name)}” to the ${bin}?`, `Its pictures and videos${n ? ` and ${n === 1 ? 'its export' : `its ${n} exports`}` : ''} go with it. You can get it back from the ${bin}.`, `Move to ${bin}`)) return
  await attempt(async () => { await act({ do: 'trash', name: f.name }); await refresh(); toast(`Moved ${leaf(f.name)} to the ${bin}`) })
}
async function cleanUp(f: File) {
  if (!await confirm(`Clean up “${leaf(f.name)}”?`, `${size(f.unused)} of pictures, video and sound in this file isn't on any board. It goes to the ${bin}; what you made doesn't change.`, 'Clean up')) return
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
  d.append(el('h2', { textContent: `Exports of ${leaf(f.name)}` }), list, el('menu', {}, el('button', { textContent: 'Done', className: 'primary', onclick: () => d.close() })))
  d.onclose = () => { if (d.contains($('toast'))) screen.append($('toast')); d.remove(); refresh() }
  document.body.append(d)
  d.showModal()
}
