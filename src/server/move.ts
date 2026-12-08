// Windows will not put a file where another program has one open, if only for a moment: a virus
// scanner, Dropbox, or the page reading it. So there it is worth trying again.

import { rename } from 'node:fs/promises'

export async function move(from: string, to: string) {
  for (let tries = 0; ; tries++) {
    try { return await rename(from, to) } catch (e) {
      const busy = ['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')
      if (process.platform !== 'win32' || !busy || tries >= 8) throw e
      await new Promise(r => setTimeout(r, 20 * (tries + 1)))
    }
  }
}
