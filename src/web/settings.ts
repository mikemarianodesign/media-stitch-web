// The Settings panel. Everything takes effect at once.

import { PRESETS } from '../core/model.ts'
import type { Font } from './fonts.ts'
import { iconButton } from './icons.ts'
import { post } from './state.ts'
import { $, ago, attempt, bin, button, confirm, el, finder, toast } from './ui.ts'

interface Settings { folder: string; fixed: boolean; agents: boolean; preset: string; duration: number; agentAt: number; started: number; restartable: boolean; updated: boolean; places: { name: string; path: string }[]; backedUp: string | null
  images: 'auto' | 'chatgpt' | 'openai' | 'off'; pictures: Pictures }
interface Pictures { chatgpt: { ready: boolean; note: string }; openai: { ready: boolean; note: string }; using: 'chatgpt' | 'openai' | null; why: string }

const panel = $<HTMLDialogElement>('settings'), inside = $('settingsbody')
let loadFonts: () => Promise<Font[]>
let now: Settings

export function startSettings(fonts: () => Promise<Font[]>) {
  loadFonts = fonts
  for (const b of document.querySelectorAll<HTMLElement>('[data-settings]')) b.onclick = () => showSettings(b.dataset.settings!)
  $('closesettings').onclick = () => panel.close()
  panel.addEventListener('close', () => { if (panel.contains($('toast'))) (document.querySelector('dialog[open]') ?? $('stage')).append($('toast')) })
  // Said once a load: newer code is on disk than the server running it.
  fetch('/api/settings').then(r => r.json()).then((s: Settings) => { if (s.updated) toast(s.restartable ? 'Media Stitch Web was updated. Restart it in Settings.' : 'Media Stitch Web was updated. Restart it in the terminal.', true) }).catch(() => {})
  const pick = $<HTMLInputElement>('pickfont')
  pick.onchange = () => { if (pick.files?.length) addFonts([...pick.files]).finally(() => { pick.value = '' }) }
}

export const isFont = (f: File) => /\.(ttf|otf)$/i.test(f.name)
export async function addFonts(list: File[]) {
  await attempt(async () => {
    for (const f of list) {
      const r = await fetch(`/api/fonts?${new URLSearchParams({ name: f.name })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: f })
      if (!r.ok) throw new Error((await r.json()).error)
    }
    await loadFonts()
    toast(`Added ${list.map(f => f.name.replace(/\.\w+$/, '')).join(', ')}`)
  })
  if (panel.open) await draw()
}

export async function showSettings(section = '') {
  await attempt(async () => {
    await draw()
    if (!panel.open) panel.showModal()
    if (section) document.getElementById(`set-${section}`)?.scrollIntoView()
    else inside.scrollTop = 0
    panel.focus()
  })
}

/** Whether it was taken: a refusal is shown as it happens, and nothing after it should say otherwise. */
async function set(m: Partial<Settings>): Promise<boolean> {
  let ok = false
  await attempt(async () => { now = await post('/api/settings', m); ok = true; if (m.folder) await loadFonts() })
  await draw()
  return ok
}

async function draw(fresh = false) {
  now = await (await fetch(fresh ? '/api/settings?fresh' : '/api/settings')).json()
  const fonts = (await (await fetch('/api/fonts')).json() as Font[]).filter(f => f.file)
  const scroll = inside.scrollTop
  inside.replaceChildren(...(now.updated ? [app()] : []), folder(), agents(), pictures(), newFiles(), fontList(fonts), ...(now.updated ? [] : [app()]))
  inside.scrollTop = scroll
}

const part = (id: string, title: string, note: string, ...kids: Node[]) => el('section', { id: `set-${id}` }, el('h3', { textContent: title }), ...(note ? [el('p', { textContent: note })] : []), ...kids)
const row = (label: string, control: Node) => el('label', { className: 'setting' }, el('span', { textContent: label }), control)

function folder() {
  const field = el('input', { value: now.folder, disabled: now.fixed, ariaLabel: 'Files folder', spellcheck: false, autocomplete: 'off' })
  const use = (f: string) => f && f !== now.folder && set({ folder: f })
  field.onchange = () => use(field.value)
  field.onkeydown = e => { if (e.key === 'Enter') field.blur(); if (e.key === 'Escape') { e.preventDefault(); field.value = now.folder; field.blur() } }
  const choose = button('Choose…', '', () => attempt(async () => { choose.disabled = true; try { const r = await post('/api/pick'); if (r.folder) await use(r.folder) } finally { choose.disabled = false } }))
  choose.disabled = now.fixed
  return part('folder', 'Files folder', now.fixed ? 'Given when the app was started, so it can\'t be changed here.' : 'Where your files are kept. Choosing another folder moves nothing: files you\'ve already made stay where they are.',
    el('div', { className: 'line' }, field, choose, iconButton('folder_open', finder, () => attempt(() => post('/api/manage', { do: 'reveal' })))), backup())
}

/** Whether the files would survive losing this computer, and one press to make it so. */
function backup() {
  const box = el('div', { className: now.backedUp ? 'backup safe' : 'backup' })
  if (now.backedUp) {
    box.append(el('p', { textContent: `In ${now.backedUp}, so your files are backed up.` }))
    return box
  }
  box.append(el('p', {}, el('b', { textContent: 'Only on this computer. ' }), now.places.length
    ? 'If it is lost or breaks, so are your files. Move them to a cloud folder and they are backed up from then on.'
    : 'If it is lost or breaks, so are your files. Install iCloud Drive, Dropbox, Google Drive or OneDrive, then come back here to move them there.'))
  if (now.fixed || !now.places.length) return box
  box.append(el('div', { className: 'line' }, ...now.places.map(p => button(`Move to ${p.name}`, 'upload_file', () => attempt(async () => {
    if (!await confirm(`Move your files to ${p.name}?`, `They are copied into ${p.name}, checked, and the app carries on from there. Then the old folder goes to the ${bin}, so nothing is lost if anything goes wrong. A lot of video can take a few minutes.`, 'Move')) return
    toast(`Moving your files to ${p.name}…`, true)
    now = await post('/api/settings', { moveTo: p.path })
    await loadFonts()
    toast(`Your files are in ${p.name} now`)
    await draw()
  })))))
  return box
}

function agents() {
  const on = el('input', { type: 'checkbox', checked: now.agents, onchange: () => set({ agents: on.checked }) })
  on.className = 'switch'
  const address = `${location.origin}/mcp`
  const copy = (title: string, text: string) => el('div', { className: 'copy' }, el('small', { textContent: title }), el('div', { className: 'line' }, el('code', { textContent: text }),
    iconButton('content_copy', 'Copy', () => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Select the text and copy it')))))
  return part('agents', 'Agents', now.agentAt ? `Last used ${ago(now.agentAt)}.` : 'No agent has connected since the app was started.',
    row('Let agents on this computer make and edit files', on),
    ...(now.agents ? [copy('Claude Code: paste this in a terminal', `claude mcp add --transport http --scope user media-stitch-web ${address}`), copy('Cursor, VS Code and others: add this as an HTTP MCP server', address)] : []))
}

/** Where pictures an agent asks for are made: ChatGPT through Codex, or an OpenAI key. Neither is needed for anything else. */
function pictures() {
  const p = now.pictures
  const names = { auto: 'Whichever is set up', chatgpt: 'ChatGPT', openai: 'OpenAI API key', off: 'Off' }
  const use = el('select', { onchange: () => set({ images: use.value as Settings['images'] }) }, ...Object.entries(names).map(([v, t]) => new Option(t, v)))
  use.value = now.images
  const state = (ready: boolean, title: string, note: string, ...kids: Node[]) =>
    el('div', { className: ready ? 'source ready' : 'source' }, el('p', {}, el('b', { textContent: `${ready ? '✓' : '○'} ${title}. ` }), note), ...kids)
  const key = el('input', { type: 'password', placeholder: p.openai.ready ? 'Paste a new key to replace it' : 'sk-…', ariaLabel: 'OpenAI API key', spellcheck: false, autocomplete: 'off' })
  const save = button('Save key', '', () => key.value.trim() && set({ openaiKey: key.value.trim() } as any).then(ok => ok && toast('Saved the key')))
  key.onkeydown = e => { if (e.key === 'Enter') save.click() }
  const keyRow = el('div', { className: 'line' }, key, save, ...(p.openai.ready && !p.openai.note.includes('OPENAI_API_KEY') ? [iconButton('delete', 'Remove the key', () => set({ openaiKey: '' } as any).then(ok => ok && toast('Removed the key')))] : []))
  const summary = p.using ? `Agents can make pictures, with ${p.using === 'chatgpt' ? 'ChatGPT' : 'your OpenAI key'}.` : p.why
  return part('pictures', 'Pictures', `For shots there is no real art for, such as a product photo or a backdrop, an agent can have a picture made and placed in the file. ${summary}`,
    row('Make pictures with', use),
    state(p.chatgpt.ready, 'ChatGPT', p.chatgpt.note, button('Check again', 'refresh', () => attempt(() => draw(true)))),
    state(p.openai.ready, 'OpenAI API key', p.openai.note, keyRow))
}

/** Restarting picks up new code. While there is some it comes first; otherwise it waits at the bottom. */
function app() {
  const note = now.updated ? 'Updated since it started. Restart to use the new version.' : `Running since ${ago(now.started)}.`
  if (!now.restartable) return part('app', 'Media Stitch Web', `${note} It was started without npm start, so restart it in the terminal: press Ctrl-C, then run npm start.`)
  const go = button('Restart', 'restart_alt', () => attempt(async () => {
    go.disabled = true
    try { await post('/api/restart') } catch (e) { go.disabled = false; throw e }
    toast('Restarting…', true)
    // Back when the server answers as a new one; reloading then brings the new page too.
    for (let i = 0; i < 240; i++) {
      await new Promise(r => setTimeout(r, 500))
      const s: Settings | null = await fetch('/api/settings').then(r => r.ok ? r.json() : null).catch(() => null)
      if (s && s.started !== now.started) return location.reload()
    }
    toast('It did not come back. Look at the terminal it was started in.', true)
  }))
  if (now.updated) go.classList.add('primary')
  return part('app', 'Media Stitch Web', note, go)
}

function newFiles() {
  const names: Record<string, string> = { '9:16': '9:16 story or reel', '4:5': '4:5 post', '1:1': '1:1 square', '16:9': '16:9 wide' }
  const shape = el('select', { onchange: () => set({ preset: shape.value }) }, ...Object.keys(PRESETS).map(p => new Option(names[p] ?? p, p)))
  shape.value = now.preset
  const length = el('input', { type: 'number', min: '1', max: '300', step: 'any', value: String(now.duration), onchange: () => set({ duration: Number(length.value) || now.duration }) })
  return part('new', 'New files', '', row('Shape', shape), row('Length in seconds', length))
}

function fontList(fonts: Font[]) {
  const list = el('div', { className: 'list' }, ...fonts.map(f => {
    const name = el('span', {}, el('b', { textContent: f.family }))
    name.style.fontFamily = `"${f.family}"`
    return el('div', {}, name, iconButton('delete', `Move to ${bin}`, () => attempt(async () => { await post('/api/manage', { do: 'trashFont', font: f.file }); await loadFonts(); await draw(); toast(`Moved ${f.family} to the ${bin}`) })))
  }))
  return part('fonts', 'Fonts', 'All of Google Fonts is in the font menu. For any other font, add .ttf or .otf files here, or drop them on the window.', ...(fonts.length ? [list] : []), button('Add fonts…', 'upload_file', () => $('pickfont').click()))
}
