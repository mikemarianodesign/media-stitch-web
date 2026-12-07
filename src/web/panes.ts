// The dividers between panels. Drag one to resize, double-click it to put it back.

type Pane = 'left' | 'right' | 'bottom' | 'name'
const body = document.body
/** Least the canvas can be left with: room for its toolbar. */
const CANVAS = 340, TALL = 240
const px = (p: Pane) => parseFloat(getComputedStyle(body).getPropertyValue(`--${p}`))
const open = () => !body.classList.contains('nolayers')

const start = { left: 220, right: 264, get bottom() { return Math.round(innerHeight * 0.32) }, name: 262 }
const limit: Record<Pane, () => [number, number]> = {
  left: () => [160, Math.min(innerWidth - px('right') - CANVAS, 520)],
  right: () => [220, Math.min(innerWidth - (open() ? px('left') : 0) - CANVAS, 520)],
  bottom: () => [120, innerHeight - TALL],
  name: () => [130, Math.min(innerWidth * 0.5, 600)],
}
const saved: Partial<Record<Pane, number>> = (() => { try { return JSON.parse(localStorage.getItem('panes') ?? '{}') } catch { return {} } })()

function size(p: Pane, v: number) {
  const [lo, hi] = limit[p]()
  const to = Math.max(Math.min(Math.round(v), hi), lo)
  body.style.setProperty(`--${p}`, to + 'px')
  return to
}
function keep(p: Pane, v: number) { saved[p] = size(p, v); localStorage.setItem('panes', JSON.stringify(saved)) }

export function startPanes() {
  const panes = Object.keys(start) as Pane[]
  // All of them before any is limited, since each limit reads the others.
  const restore = () => {
    for (const p of panes) body.style.setProperty(`--${p}`, (saved[p] ?? start[p]) + 'px')
    for (const p of panes) size(p, saved[p] ?? start[p])
  }
  restore()
  addEventListener('resize', restore)

  for (const g of document.querySelectorAll<HTMLElement>('.grip')) {
    const p = g.dataset.pane as Pane, up = p === 'bottom', flip = up || p === 'right' ? -1 : 1
    let from: { at: number; v: number } | null = null
    const where = (e: PointerEvent) => up ? e.clientY : e.clientX
    g.onpointerdown = e => {
      if (e.button) return
      e.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.blur()
      from = { at: where(e), v: px(p) }
      g.classList.add('on')
      g.setPointerCapture(e.pointerId)
    }
    g.onpointermove = e => { if (from) size(p, from.v + (where(e) - from.at) * flip) }
    const end = () => {
      if (!from) return
      const moved = px(p) !== from.v
      from = null
      g.classList.remove('on')
      if (moved) keep(p, px(p))
    }
    g.onpointerup = g.onpointercancel = end
    g.ondblclick = () => { delete saved[p]; localStorage.setItem('panes', JSON.stringify(saved)); size(p, start[p]) }
    g.onkeydown = e => {
      const step = ({ ArrowLeft: -10, ArrowRight: 10, ArrowUp: -10, ArrowDown: 10 } as Record<string, number>)[e.key]
      if (!step || up !== (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return
      e.preventDefault(); e.stopPropagation()
      keep(p, px(p) + step * flip)
    }
  }
}
