import type { IncomingMessage } from 'node:http'

/**
 * A web page must never drive this tool. Host defeats DNS rebinding (a hostile domain pointed at
 * 127.0.0.1 still names itself); Origin, when there is one, must be this very server; and a POST
 * must be JSON, MP4 or raw bytes, which a browser will not send across origins without asking first.
 *
 * A *.ts.net name is this Mac on its own tailnet, through `tailscale serve` (HTTPS, tailnet only):
 * MagicDNS names resolve only inside the tailnet, so a hostile page cannot rebind one to here.
 */
export function refusal(req: Pick<IncomingMessage, 'headers' | 'method'>, port: number): string | null {
  const local = [`127.0.0.1:${port}`, `localhost:${port}`]
  const host = (req.headers.host ?? '').toLowerCase()
  const tailnet = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d+)?$/.test(host)
  if (!tailnet && !local.includes(host)) return 'Host not allowed'
  const origin = req.headers.origin?.toLowerCase()
  const same = tailnet ? [`https://${host}`] : local.map(h => `http://${h}`)
  if (origin !== undefined && !same.includes(origin)) return 'Origin not allowed'
  if (req.method === 'POST' && !/^(application\/(json|octet-stream)|video\/mp4)\b/i.test(req.headers['content-type'] ?? '')) return 'Content-Type not allowed'
  return null
}
