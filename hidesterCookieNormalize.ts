/**
 * Chrome DevTools "Copy as cURL" often emits cookies as `name@host=value`.
 * The HTTP Cookie header on the wire should use `name=value` only.
 */
export function normalizeChromeCookieHeader(value: string): string {
  if (!value) return value
  return value
    .split(';')
    .map((segment) => {
      const s = segment.trim()
      if (!s) return ''
      const eq = s.indexOf('=')
      if (eq === -1) return s
      let name = s.slice(0, eq).trim()
      const cookieValue = s.slice(eq + 1)
      const at = name.indexOf('@')
      if (at !== -1) {
        const hostPart = name.slice(at + 1)
        if (hostPart.includes('.')) {
          name = name.slice(0, at)
        }
      }
      return `${name}=${cookieValue}`
    })
    .filter(Boolean)
    .join('; ')
}

const DROP_HEADER = new Set([
  'host',
  'connection',
  'keep-alive',
  'content-length',
  'transfer-encoding',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest',
  'sec-fetch-storage-access',
  'sec-fetch-user',
  'priority',
  'te',
  'trailer',
])

/** Headers safe to send from Node fetch to Hidester. */
export function buildHidesterUpstreamHeaders(
  raw: Record<string, string>,
  hidesterOrigin: string,
): Headers {
  const h = new Headers()
  for (const [k, v] of Object.entries(raw)) {
    if (!v) continue
    const lk = k.toLowerCase()
    if (DROP_HEADER.has(lk)) continue
    const val = lk === 'cookie' ? normalizeChromeCookieHeader(v) : v
    h.set(k, val)
  }
  h.set('Origin', hidesterOrigin)
  return h
}
