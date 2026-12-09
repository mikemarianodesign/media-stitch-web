// Export Selection: each chosen layer as its own picture, cropped to it, for logos and artwork used elsewhere.

import type { Layer } from '../core/model.ts'
import { app, board, post } from './state.ts'
import { button, el, toast } from './ui.ts'

const SIZES: [string, string][] = [['1', '1×'], ['2', '2×'], ['4', '4×'], ['8', '8×'], ['width', 'Width in pixels']]

/** Asks how, then saves them. Remembered between uses, since a set of logos is usually exported the same way twice. */
export function exportLayers(layers: Layer[]) {
  const b = board()
  if (!b || !layers.length) return
  const was = JSON.parse(localStorage.getItem('exportLayers') ?? '{}')
  const format = el('select', {}, new Option('PNG, transparent', 'png'), new Option('JPEG, on the board\'s background', 'jpg'))
  format.value = was.format ?? 'png'
  const size = el('select', {}, ...SIZES.map(([v, t]) => new Option(t, v)))
  size.value = was.size ?? '2'
  const width = el('input', { type: 'number', min: '1', max: '8192', step: '1', value: String(was.width ?? 2000), ariaLabel: 'Width in pixels' })
  const padding = el('input', { type: 'number', min: '0', max: '2000', step: '1', value: String(was.padding ?? 0), ariaLabel: 'Space round each, in points' })
  const vectors = layers.some(l => l.type === 'image' && l.media?.toLowerCase().endsWith('.svg'))
  const svg = el('input', { type: 'checkbox', checked: was.svg ?? true })
  const widthRow = el('label', {}, el('span', { textContent: 'Width' }), width)
  const shown = () => { widthRow.hidden = size.value !== 'width' }
  size.onchange = shown
  shown()

  const d = el('dialog', { className: 'layerexport' })
  const go = el('button', { className: 'primary', textContent: 'Export' })
  const form = el('form', {
    onsubmit: async e => {
      e.preventDefault()
      const o = { format: format.value, size: size.value, width: Math.round(Number(width.value)) || 2000, padding: Math.max(0, Number(padding.value) || 0), svg: svg.checked }
      localStorage.setItem('exportLayers', JSON.stringify(o))
      d.close()
      toast(`Exporting ${layers.length === 1 ? layers[0]!.name : `${layers.length} layers`}…`, true)
      const j = await post('/api/export', {
        board: b.id, layers: layers.map(l => l.id), format: o.format, time: app.time, padding: o.padding, svg: vectors && o.svg,
        ...(o.size === 'width' ? { width: o.width } : { scale: Number(o.size) }),
      }).catch(e => ({ error: e.message }))
      if (j.error) return toast(j.error)
      const paths: string[] = j.paths ?? [], notes = (j.said ?? '').split('\n').slice(paths.length + 1)
      const where = paths[0]?.replace(/[/\\][^/\\]+$/, '') ?? ''
      toast([paths.length === 1 ? `Saved ${paths[0]}` : `Saved ${paths.length} files in ${where}`, ...notes].join(' '), notes.length > 0)
    },
  },
    el('h2', { textContent: layers.length === 1 ? `Export ${layers[0]!.name}` : `Export ${layers.length} layers` }),
    el('p', { textContent: 'Each as its own file, named after the layer and cropped to it. SVGs stay sharp at any size.' }),
    el('label', {}, el('span', { textContent: 'Format' }), format),
    el('label', {}, el('span', { textContent: 'Size' }), size),
    widthRow,
    el('label', {}, el('span', { textContent: 'Space round' }), padding),
    ...(vectors ? [el('label', { className: 'check' }, svg, el('span', { textContent: 'Also save the SVG files' }))] : []),
    el('menu', {}, button('Cancel', '', () => d.close()), go))
  d.append(form)
  d.onclose = () => d.remove()
  document.body.append(d)
  d.showModal()
  go.focus()
}
