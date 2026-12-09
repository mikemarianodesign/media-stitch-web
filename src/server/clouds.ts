// Where this computer keeps folders that are copied to the cloud: so Settings can say whether the files
// are backed up, and offer to put them somewhere they would be. Found by where each service's folder lives;
// nothing here talks to a service.

import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, relative, isAbsolute, sep } from 'node:path'

export interface Place { name: string; path: string }

const isDir = (p: string) => stat(p).then(s => s.isDirectory(), () => false)

/** Every cloud folder found, most familiar first. */
export async function clouds(home = homedir(), platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): Promise<Place[]> {
  const out: Place[] = []
  const add = async (name: string, path: string) => { if (!out.some(p => p.path === path) && await isDir(path)) out.push({ name, path }) }
  if (platform === 'darwin') {
    await add('iCloud Drive', join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'))
    // Newer versions of each live here, one folder per account: GoogleDrive-<account>, Dropbox, OneDrive-Personal, Box-Box.
    const store = join(home, 'Library', 'CloudStorage'), found = (await readdir(store).catch(() => [])).sort()
    const named = (prefix: string, name: string) => found.filter(f => f === prefix || f.startsWith(prefix + '-'))
      .map(f => ({ f, name: found.filter(g => g === prefix || g.startsWith(prefix + '-')).length > 1 ? `${name} (${f.slice(prefix.length + 1) || name})` : name }))
    for (const { f, name } of named('GoogleDrive', 'Google Drive')) await add(name, join(store, f, 'My Drive'))
    for (const { f, name } of named('Dropbox', 'Dropbox')) await add(name, join(store, f))
    for (const { f, name } of named('OneDrive', 'OneDrive')) await add(name, join(store, f))
    for (const { f, name } of named('Box', 'Box')) await add(name, join(store, f))
  }
  if (platform === 'win32') {
    await add('iCloud Drive', join(home, 'iCloudDrive'))
    for (const k of ['OneDriveConsumer', 'OneDrive', 'OneDriveCommercial']) if (env[k]) await add(k === 'OneDriveCommercial' ? 'OneDrive for work' : 'OneDrive', env[k]!)
    // Google Drive for desktop makes a drive, G: unless that was taken.
    for (const letter of 'GHIJKLMNOPQRSTUVWXYZ') { const p = `${letter}:\\My Drive`; if (await isDir(p)) { await add('Google Drive', p); break } }
    await add('Google Drive', join(home, 'Google Drive'))
  }
  await add('Dropbox', join(home, 'Dropbox'))
  return out
}

/** Whether a folder is inside another, or is it. */
export function within(folder: string, outer: string): boolean {
  const r = relative(outer, folder)
  return r === '' || (!!r && !r.startsWith('..' + sep) && r !== '..' && !isAbsolute(r))
}

/** The cloud folder a folder is in, if any. */
export const backedUpIn = (folder: string, places: Place[]) => places.find(p => within(folder, p.path)) ?? null
