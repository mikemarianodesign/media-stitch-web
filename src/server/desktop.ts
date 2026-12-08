// The things only the computer's own desktop can do.

import { execFile, spawn } from 'node:child_process'
import { dirname } from 'node:path'

function start(cmd: string, args: string[]) { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref() }

export function openAddress(address: string) {
  if (process.platform === 'darwin') start('open', [address])
  else if (process.platform === 'win32') start('cmd', ['/c', 'start', address])
  else start('xdg-open', [address])
}

/** Show a file or folder where it lives. */
export function reveal(path: string) {
  if (process.platform === 'darwin') start('open', ['-R', path])
  else if (process.platform === 'win32') spawn('explorer', [`/select,"${path}"`], { stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).on('error', () => {}).unref()
  else start('xdg-open', [dirname(path)])
}

/** The computer's own folder picker, since a web page is never told where a folder is. null if cancelled. */
export function pickFolder(): Promise<string | null> {
  const [cmd, args] = process.platform === 'darwin'
    ? ['osascript', ['-e', 'activate', '-e', 'POSIX path of (choose folder with prompt "Where should Media Stitch Web keep your files?")']]
    : process.platform === 'win32'
      ? ['powershell', ['-NoProfile', '-STA', '-Command', '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; if ($d.ShowDialog() -eq "OK") { $d.SelectedPath }']]
      : ['zenity', ['--file-selection', '--directory']]
  return new Promise((ok, fail) => execFile(cmd as string, args as string[], (e, out) => {
    if ((e as NodeJS.ErrnoException | null)?.code === 'ENOENT') fail(new Error('There is no folder picker here; type the path instead'))
    else ok(e ? null : out.trim() || null)
  }))
}
