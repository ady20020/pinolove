import { HIDESTER_ORIGIN } from '../config/hidesterUrls'
import type { ParsedCurl } from './parseCurl'
import { parseCurl } from './parseCurl'

/**
 * Never call `https://www.pinalove.com/...` from the Hidester tab: the proxy
 * injects fetch wrappers and direct pinalove requests often get
 * `ERR_CONNECTION_RESET`. Always use the Hidester origin.
 */
function messengerFetchUrl(curlUrl: string): string {
  try {
    const u = new URL(curlUrl)
    if (u.hostname === 'proxy.hidester.one') {
      return u.toString()
    }
    if (u.hostname.endsWith('pinalove.com')) {
      return `${HIDESTER_ORIGIN}${u.pathname}${u.search}`
    }
    return u.toString()
  } catch {
    return curlUrl
  }
}

/** If curl copied Referer from pinalove.com, rewrite to the proxy origin. */
function refererForConsole(refererHeader: string, cpo: string): string {
  if (!refererHeader) return ''
  try {
    const u = new URL(refererHeader)
    if (u.hostname.endsWith('pinalove.com')) {
      const qs =
        u.search ||
        (cpo ? `?__cpo=${encodeURIComponent(cpo)}` : '')
      return `${HIDESTER_ORIGIN}${u.pathname}${qs}`
    }
    return refererHeader
  } catch {
    return refererHeader
  }
}

function extractCpoFromMessengerUrl(url: string): string {
  try {
    const q = new URL(url).searchParams.get('__cpo')
    return q ?? ''
  } catch {
    return ''
  }
}

function headerObjectForFetch(parsed: ParsedCurl): Record<string, string> {
  const out: Record<string, string> = {}
  const copy = [
    'content-type',
    'accept',
    'accept-language',
    'x-requested-with',
  ] as const
  for (const k of copy) {
    const v = parsed.headers[k]
    if (v) out[k] = v
  }
  if (
    parsed.method === 'POST' &&
    parsed.body &&
    !out['content-type'] &&
    !parsed.headers['content-type']
  ) {
    out['Content-Type'] =
      'application/x-www-form-urlencoded; charset=UTF-8'
  }
  return out
}

/**
 * Build a paste-for-console snippet: same-origin `fetch` on
 * `https://proxy.hidester.one` with `credentials: "include"` so the browser
 * sends real proxy cookies (unlike localhost dev tools).
 */
export function generateSingleConsoleScript(substitutedCurl: string): string | null {
  const parsed = parseCurl(substitutedCurl)
  if (!parsed) return null

  const cpo = extractCpoFromMessengerUrl(parsed.url)
  const fetchUrl = messengerFetchUrl(parsed.url)
  const ref = refererForConsole(parsed.headers['referer'] ?? '', cpo)
  const headers = headerObjectForFetch(parsed)
  const headersJson = JSON.stringify(headers, null, 2)
    .split('\n')
    .join('\n  ')

  const refLine = ref
    ? `    referrer: ${JSON.stringify(ref)},\n`
    : ''

  if (parsed.method === 'POST' && parsed.body !== undefined) {
    return `// Hidester — single POST (paste in Console on https://proxy.hidester.one …)
// Tab must be on THIS proxy origin. Do NOT use https://www.pinalove.com/... here
// (connection reset). URL must stay on proxy.hidester.one.

void (async () => {
  const url = ${JSON.stringify(fetchUrl)};
  const body = ${JSON.stringify(parsed.body)};
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
${refLine}    headers: ${headersJson},
    body,
  });
  const text = await res.text();
  console.log("HTTP", res.status, text);
})();`
  }

  return `// Hidester — GET (paste in Console on https://proxy.hidester.one …)
// Use proxy host only — not www.pinalove.com.

void (async () => {
  const url = ${JSON.stringify(fetchUrl)};
  const res = await fetch(url, {
    method: "GET",
    credentials: "include",
${refLine}    headers: ${headersJson},
  });
  const text = await res.text();
  console.log("HTTP", res.status, text);
})();`
}


/**
 * Loop many usernames in-console (same path/body pattern as curl).
 */
export function generateLoopConsoleScript(
  substitutedTemplateCurl: string,
  usernames: string[],
  delayBetweenMs = 800,
): string | null {
  const parsed = parseCurl(substitutedTemplateCurl)
  if (!parsed?.body || parsed.method !== 'POST') return null

  const params = new URLSearchParams(parsed.body)
  if (!params.has('to')) return null

  const fetchUrl = messengerFetchUrl(parsed.url)
  const cpo = extractCpoFromMessengerUrl(parsed.url)
  const headers = headerObjectForFetch(parsed)
  const headersJson = JSON.stringify(headers, null, 2)
    .split('\n')
    .join('\n    ')
  const bodySeed = JSON.stringify(parsed.body)
  const usersJson = JSON.stringify(usernames, null, 2)

  const delayHint =
    delayBetweenMs < 60_000
      ? `~${Math.round(delayBetweenMs / 1000)} s between users`
      : `~${Math.round(delayBetweenMs / 60000)} min between users`
  return `// Hidester — loop (Console on https://proxy.hidester.one …)
// All bindings are inside this async function so re-pasting does not redeclare globals.
// Fetch URL must be proxy.hidester.one — never www.pinalove.com (connection reset).
// ${delayHint} (${delayBetweenMs} ms).

void (async () => {
  const USERS = ${usersJson};
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const url = ${JSON.stringify(fetchUrl)};
  const cpoParam = ${JSON.stringify(cpo)};
  for (const user of USERS) {
    const p = new URLSearchParams(${bodySeed});
    p.set("to", user);
    const body = p.toString();
    const referrer =
      "https://proxy.hidester.one/" +
      encodeURIComponent(user) +
      "?__cpo=" +
      encodeURIComponent(cpoParam);
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      referrer,
      headers: ${headersJson},
      body,
    });
    const text = await res.text();
    console.log(user, res.status, text.slice(0, 120));
    await delay(${delayBetweenMs});
  }
})();`
}
