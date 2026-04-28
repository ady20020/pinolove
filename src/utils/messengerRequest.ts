import type { ParsedCurl } from './parseCurl'
import {
  buildFetchInitForProxy,
  parseCurl,
  substituteUsernameInCurl,
  toProxiedFetchUrl,
} from './parseCurl'

export type MessengerResult = {
  ok: boolean
  status: number
  bodyPreview: string
  error?: string
}

function isHidesterUrl(url: string): boolean {
  try {
    return new URL(url).hostname === 'proxy.hidester.one'
  } catch {
    return false
  }
}

function pathAndQuery(url: string): string | null {
  try {
    const u = new URL(url)
    return `${u.pathname}${u.search}`
  } catch {
    return null
  }
}

/**
 * Dev-only: POST JSON to Vite/Preview; Node forwards to Hidester with your
 * curl headers (real Origin, cookies). Same localhost tab as the UI.
 */
async function runViaNodeForward(parsed: ParsedCurl): Promise<MessengerResult> {
  const pq = pathAndQuery(parsed.url)
  if (!pq) {
    return {
      ok: false,
      status: 0,
      bodyPreview: '',
      error: 'Invalid URL',
    }
  }

  const fwdHeaders: Record<string, string> = {}
  for (const [k, v] of Object.entries(parsed.headers)) {
    if (!v) continue
    const lk = k.toLowerCase()
    if (lk === 'host') continue
    fwdHeaders[k] = v
  }

  let apiRes: Response
  try {
    apiRes = await fetch('/api/hidester-forward', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pathAndQuery: pq,
        method: parsed.method,
        headers: fwdHeaders,
        body: parsed.body,
      }),
    })
  } catch (e) {
    return {
      ok: false,
      status: 0,
      bodyPreview: '',
      error: e instanceof Error ? e.message : String(e),
    }
  }

  let json: {
    status?: number
    body?: string
    error?: string
  }
  try {
    json = (await apiRes.json()) as {
      status?: number
      body?: string
      error?: string
    }
  } catch {
    return {
      ok: false,
      status: apiRes.status,
      bodyPreview: '',
      error: 'Bad JSON from dev forward',
    }
  }

  if (!apiRes.ok || json.error) {
    return {
      ok: false,
      status: 0,
      bodyPreview: (json.body ?? '').slice(0, 200),
      error: json.error ?? `forward HTTP ${apiRes.status}`,
    }
  }

  const status = json.status ?? 0
  const text = json.body ?? ''
  const bodyPreview =
    text.length > 200 ? `${text.slice(0, 200)}…` : text || '(empty)'
  if (status < 200 || status >= 300) {
    return {
      ok: false,
      status,
      bodyPreview,
      error: `HTTP ${status}`,
    }
  }
  return { ok: true, status, bodyPreview }
}

async function runViaBrowserProxy(parsed: ParsedCurl): Promise<MessengerResult> {
  const fetchUrl = toProxiedFetchUrl(parsed.url)
  const res = await fetch(fetchUrl, buildFetchInitForProxy(parsed, fetchUrl))
  const text = await res.text()
  const bodyPreview =
    text.length > 200 ? `${text.slice(0, 200)}…` : text || '(empty)'
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      bodyPreview,
      error: `HTTP ${res.status}`,
    }
  }
  return { ok: true, status: res.status, bodyPreview }
}

export async function runMessengerInterest(
  messageCurlTemplate: string,
  templateUsername: string,
  targetUsername: string,
): Promise<MessengerResult> {
  const replaced = substituteUsernameInCurl(
    messageCurlTemplate,
    templateUsername,
    targetUsername,
  )
  const parsed = parseCurl(replaced)
  if (!parsed) {
    return {
      ok: false,
      status: 0,
      bodyPreview: '',
      error: 'Invalid curl after substitution',
    }
  }

  try {
    const useNode =
      import.meta.env.DEV && isHidesterUrl(parsed.url)
    if (useNode) {
      return await runViaNodeForward(parsed)
    }
    return await runViaBrowserProxy(parsed)
  } catch (e) {
    return {
      ok: false,
      status: 0,
      bodyPreview: '',
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
