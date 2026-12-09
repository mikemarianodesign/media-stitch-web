// What `npm start` runs: build the page, start the server, and start it again whenever it asks to be
// (Settings › Restart), so new code is picked up without going back to the terminal.
// Usage: node src/server/run.ts [workspace folder]

import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { RESTART } from './restart.ts'

const here = join(import.meta.dirname, '../..')

/** The page is served from dist/, so a restart builds it first or it would stay as it was. */
function build(): boolean {
  const r = spawnSync(process.execPath, [join(here, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: here, stdio: 'inherit' })
  return r.status === 0
}

let child: ReturnType<typeof spawn> | null = null
// Ctrl-C reaches the server as well, which saves and stops; this waits for it rather than leaving it behind.
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { if (child) child.kill(s); else process.exit(130) })

for (let first = true; ; first = false) {
  if (!build()) {
    if (first) process.exit(1)
    console.error('The page did not build; starting with what built last time.')
  }
  // Opened in the browser once; after a restart the open tab reloads itself.
  const env = { ...process.env, MSW_RESTARTABLE: '1', ...(first ? {} : { NO_OPEN: '1' }) }
  child = spawn(process.execPath, [join(here, 'src/server/main.ts'), ...process.argv.slice(2)], { cwd: here, stdio: 'inherit', env })
  const code = await new Promise<number | null>(done => child!.on('exit', (c, sig) => done(sig ? null : c)))
  child = null
  if (code !== RESTART) process.exit(code ?? 0)
  console.log('Restarting…')
}
