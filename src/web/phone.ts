// On a phone the canvas has the screen, with play and the playhead under it. A bar at the bottom
// opens one panel at a time (layers, properties or the whole timeline) under the canvas, which
// shrinks to make room, so what is being changed stays in sight. Files opens the file browser.

import { showFiles } from './files.ts'

export const phone = matchMedia('(max-width: 760px)')
type Sheet = 'layers' | 'inspector' | 'timeline'

export function showSheet(s: Sheet | null) {
  if (s) document.body.dataset.sheet = s
  else delete document.body.dataset.sheet
  for (const b of document.querySelectorAll<HTMLElement>('#phonetabs [data-sheet]')) b.ariaPressed = String(b.dataset.sheet === s)
}

export function startPhone() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#phonetabs [data-sheet]')) {
    const s = b.dataset.sheet!
    b.onclick = () => {
      if (s === 'files') return showFiles()
      showSheet(document.body.dataset.sheet === s ? null : s as Sheet)
    }
  }
  showSheet(null)
}
