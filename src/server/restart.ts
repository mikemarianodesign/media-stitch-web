// Restarting from the page. The launcher (run.ts) starts the server again when it exits with RESTART.

import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

export const RESTART = 75

/** Whether the app's own code on disk is newer than the running server: a pull, a branch switch, an edit. */
export async function changedSince(here: string, since: number): Promise<boolean> {
  const newer = async (path: string): Promise<boolean> => {
    const s = await stat(path).catch(() => null)
    if (!s) return false
    if (!s.isDirectory()) return s.mtimeMs > since
    for (const e of await readdir(path)) if (await newer(join(path, e))) return true
    return false
  }
  for (const p of ['src', 'index.html', 'package.json']) if (await newer(join(here, p))) return true
  return false
}
