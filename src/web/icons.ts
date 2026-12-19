// Material Symbols (Apache 2.0), kept in icons/ so the tool works offline.

const files = import.meta.glob<string>('./icons/*.svg', { eager: true, query: '?raw', import: 'default' })
const art = new Map(Object.entries(files).map(([path, svg]) => [path.slice(8, -4), svg]))

export function icon(name: string): HTMLElement {
  const i = document.createElement('i')
  i.className = 'icon'
  i.ariaHidden = 'true'
  i.innerHTML = art.get(name) ?? ''
  return i
}
export const mac = /Mac|iP/.test(navigator.platform)
/** Keys as they are written on this computer: "⇧⌘Z" is "Ctrl+Shift+Z" on a PC. */
export const keys = (s: string) => mac ? s : s.replace(/[⇧⌥⌘]+(?=\S)/g, m => (m.includes('⌘') ? 'Ctrl+' : '') + (m.includes('⌥') ? 'Alt+' : '') + (m.includes('⇧') ? 'Shift+' : ''))
/** A button that is only an icon, named by its tip. */
export function iconButton(name: string, tip: string, run?: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.className = 'plain'
  b.title = b.ariaLabel = keys(tip)
  b.append(icon(name))
  if (run) b.onclick = run
  return b
}
export function setIcon(el: Element, name: string) { el.querySelector('.icon')?.replaceWith(icon(name)) }

/** Fills in the icons written in index.html. */
for (const el of document.querySelectorAll<HTMLElement>('[data-icon]')) el.prepend(icon(el.dataset.icon!))
for (const el of document.querySelectorAll<HTMLElement>('[title]')) el.title = keys(el.title)
for (const el of document.querySelectorAll('option')) el.textContent = keys(el.textContent!)
for (const el of document.querySelectorAll<HTMLElement>('button[title]')) if (!el.textContent!.trim()) el.ariaLabel = el.title

// MARK: tips. The browser's own take a second to come up, too long for a bar of icons.

const tip = document.createElement('div')
tip.id = 'tip'
tip.hidden = true
document.body.append(tip)
let timer = 0, over: HTMLElement | null = null
const hide = () => { clearTimeout(timer); tip.hidden = true; over = null }
document.addEventListener('pointerover', e => {
  // A finger has no hover: a tap would leave a tip up until the next one.
  if (e.pointerType !== 'mouse') return hide()
  const el = (e.target as Element).closest<HTMLElement>('[title], [data-tip]')
  if (el === over) return
  hide()
  if (!el) return
  over = el
  if (el.title) { el.dataset.tip = el.title; el.removeAttribute('title') }
  timer = window.setTimeout(() => {
    if (!el.isConnected) return hide()
    // It may have been given a new one since.
    if (el.title) { el.dataset.tip = el.title; el.removeAttribute('title') }
    // A modal covers everything outside it.
    ;([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(tip)
    tip.textContent = el.dataset.tip!
    tip.hidden = false
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect()
    const below = r.bottom + 6 + t.height < innerHeight && !el.closest('#tools')
    tip.style.left = Math.min(Math.max(r.left + r.width / 2 - t.width / 2, 6), innerWidth - t.width - 6) + 'px'
    tip.style.top = (below ? r.bottom + 6 : r.top - t.height - 6) + 'px'
  }, 350)
})
document.addEventListener('pointerdown', hide, true)
document.documentElement.addEventListener('pointerleave', hide)
