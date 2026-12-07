import type { IncomingMessage } from 'node:http'

/**
 * A web page must never drive this tool. Host defeats DNS rebinding (a hostile domain pointed at
 * 127.0.0.1 still names itself); Origin, when there is one, must be this very server; and a POST
 * must be JSON, MP4 or raw bytes, which a browser will not send across origins without asking first.
 */
export function refusal(req: Pick<IncomingMessage, 'headers' | 'method'>, port: number): string | null {
  const local = [`127.0.0.1:${port}`, `localhost:${port}`]
  if (!local.includes((req.headers.host ?? '').toLowerCase())) return 'Host not allowed'
  const origin = req.headers.origin
  if (origin !== undefined && !local.some(h => origin.toLowerCase() === `http://${h}`)) return 'Origin not allowed'
  if (req.method === 'POST' && !/^(application\/(json|octet-stream)|video\/mp4)\b/i.test(req.headers['content-type'] ?? '')) return 'Content-Type not allowed'
  return null
}
