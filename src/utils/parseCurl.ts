import { HIDESTER_ORIGIN, PINALOVE_CPO_B64 } from '../config/hidesterUrls'

export type ParsedCurl = {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

function collapseCurlLines(raw: string): string {
  return raw
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.replace(/\\\s*$/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
}

function readQuotedString(s: string, start: number): [string, number] | null {
  const q = s[start]
  if (q !== "'" && q !== '"') return null
  let j = start + 1
  let out = ''
  while (j < s.length) {
    if (s[j] === '\\' && j + 1 < s.length) {
      out += s[j + 1]
      j += 2
      continue
    }
    if (s[j] === q) return [out, j + 1]
    out += s[j]
    j++
  }
  return null
}

/**
 * Parse a curl command or treat a single http(s) URL as GET with no extra headers.
 */
export function parseCurl(input: string): ParsedCurl | null {
  const text = input.trim()
  if (!text) return null

  if (/^https?:\/\//i.test(text) && !/^curl\s/i.test(text)) {
    return { url: text, method: 'GET', headers: {} }
  }

  if (!/^curl\s/i.test(text)) return null

  const s = collapseCurlLines(text)
  let i = 0
  while (i < s.length && /\s/.test(s[i])) i++
  if (!s.slice(i, i + 4).toLowerCase().startsWith('curl')) return null
  i += 4
  while (i < s.length && /\s/.test(s[i])) i++

  // Support both `curl 'url'` and `curl --url 'url'`
  if (s.slice(i, i + 5) === '--url') {
    i += 5
    while (i < s.length && /\s/.test(s[i])) i++
  }

  const urlRead = readQuotedString(s, i)
  if (!urlRead) return null
  const [url, afterUrl] = urlRead
  i = afterUrl

  const headers: Record<string, string> = {}
  let body: string | undefined
  let method: 'GET' | 'POST' = 'GET'

  const nextFlag = (): string | null => {
    while (i < s.length && /\s/.test(s[i])) i++
    if (i >= s.length) return null
    if (s[i] !== '-') return null
    const start = i
    i++
    while (i < s.length && /[a-z0-9-]/i.test(s[i])) i++
    return s.slice(start, i)
  }

  while (i < s.length) {
    const flag = nextFlag()
    if (!flag) break
    while (i < s.length && /\s/.test(s[i])) i++

    if (flag === '-X' || flag === '--request') {
      const r = readQuotedString(s, i)
      if (r) {
        if (/post/i.test(r[0])) method = 'POST'
        i = r[1]
      } else {
        const m = s.slice(i).match(/^(\w+)/)
        if (m) {
          if (/post/i.test(m[1])) method = 'POST'
          i += m[0].length
        }
      }
      continue
    }

    if (flag === '-H' || flag === '--header') {
      const r = readQuotedString(s, i)
      if (!r) break
      const pair = r[0]
      i = r[1]
      const idx = pair.indexOf(':')
      if (idx > -1) {
        const name = pair.slice(0, idx).trim()
        const value = pair.slice(idx + 1).trim()
        headers[name.toLowerCase()] = value
      }
      continue
    }

    if (flag === '-b' || flag === '--cookie') {
      const r = readQuotedString(s, i)
      if (!r) break
      const existing = headers['cookie']
      headers['cookie'] = existing ? `${existing}; ${r[0]}` : r[0]
      i = r[1]
      continue
    }

    if (
      flag === '--data-raw' ||
      flag === '--data-binary' ||
      flag === '--data' ||
      flag === '-d'
    ) {
      const r = readQuotedString(s, i)
      if (!r) break
      body = r[0]
      method = 'POST'
      i = r[1]
      continue
    }

    const skip = readQuotedString(s, i)
    if (skip) {
      i = skip[1]
    } else {
      const m = s.slice(i).match(/^\S+/)
      if (m) i += m[0].length
      else i++
    }
  }

  if (body !== undefined && body !== '') method = 'POST'

  return { url, method, headers, body }
}

export function toProxiedFetchUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.hostname === 'proxy.hidester.one') {
      return `/hidester-proxy${u.pathname}${u.search}`
    }
  } catch {
    /* ignore */
  }
  return url
}

/** Dev proxy reads this and sets the real `Referer` upstream (browser may override `Referer`). */
export const HIDESTER_PROXY_REFERER_MIRROR = 'x-hidester-proxy-referer'

export function buildFetchInit(parsed: ParsedCurl): RequestInit {
  const h = new Headers()
  for (const [k, v] of Object.entries(parsed.headers)) {
    if (!v) continue
    h.set(k, v)
  }
  const init: RequestInit = {
    method: parsed.method,
    headers: h,
  }
  if (parsed.method === 'POST' && parsed.body !== undefined) {
    init.body = parsed.body
  }
  return init
}

/** Same as {@link buildFetchInit}, plus mirror header for local `/hidester-proxy` only. */
export function buildFetchInitForProxy(
  parsed: ParsedCurl,
  fetchUrl: string,
): RequestInit {
  const init = buildFetchInit(parsed)
  if (!fetchUrl.startsWith('/hidester-proxy')) return init
  const ref = parsed.headers['referer']
  if (!ref) return init
  const h = new Headers(init.headers)
  h.set(HIDESTER_PROXY_REFERER_MIRROR, ref)
  return { ...init, headers: h }
}

export function extractTemplateUsername(parsed: ParsedCurl): string | null {
  if (parsed.body) {
    const m = parsed.body.match(/(?:^|&)to=([^&]+)/)
    if (m?.[1]) {
      try {
        return decodeURIComponent(m[1])
      } catch {
        return m[1]
      }
    }
  }
  const ref = parsed.headers['referer']
  if (ref) {
    try {
      const u = new URL(ref)
      const seg = u.pathname.split('/').filter(Boolean)
      const first = seg[0]
      if (
        first &&
        !first.includes('.php') &&
        first !== 'browse' &&
        first !== 'nt'
      ) {
        return decodeURIComponent(first)
      }
    } catch {
      /* ignore */
    }
  }
  return null
}

/** Decode `application/x-www-form-urlencoded` body from a messenger curl for UI preview. */
export function parseCurlPostFields(body: string | undefined): {
  to: string | null
  type: string | null
  msg: string | null
  sip: string | null
  ufmcode: string | null
} {
  if (!body) {
    return { to: null, type: null, msg: null, sip: null, ufmcode: null }
  }
  const p = new URLSearchParams(body)
  return {
    to: p.get('to'),
    type: p.get('type'),
    msg: p.get('msg'),
    sip: p.get('sip'),
    ufmcode: p.get('ufmcode'),
  }
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * If the curl still points at www.pinalove.com for `/nt/messenger.php`, rewrite
 * the request URL to Hidester (when PinaLove is blocked locally).
 */
export function rewriteMessengerCurlPinaloveToHidester(curlText: string): string {
  const p = parseCurl(curlText)
  if (!p) return curlText
  try {
    const u = new URL(p.url)
    if (!u.hostname.endsWith('pinalove.com')) return curlText
    if (!u.pathname.includes('messenger')) return curlText
    const cpo = u.searchParams.get('__cpo') ?? PINALOVE_CPO_B64
    const newUrl = `${HIDESTER_ORIGIN}/nt/messenger.php?__cpo=${encodeURIComponent(cpo)}`
    if (p.url === newUrl) return curlText
    return curlText.replaceAll(p.url, newUrl)
  } catch {
    return curlText
  }
}

/** Rewrite `https://www.pinalove.com/browse.php?…` curl URL to Hidester browse. */
export function rewriteBrowseCurlPinaloveToHidester(curlText: string): string {
  const p = parseCurl(curlText)
  if (!p) return curlText
  try {
    const u = new URL(p.url)
    if (!u.hostname.endsWith('pinalove.com')) return curlText
    if (!u.pathname.toLowerCase().includes('browse')) return curlText
    const cpo = u.searchParams.get('__cpo') ?? PINALOVE_CPO_B64
    const qs = new URLSearchParams(u.search)
    qs.set('__cpo', cpo)
    const newUrl = `${HIDESTER_ORIGIN}${u.pathname}?${qs.toString()}`
    if (p.url === newUrl) return curlText
    return curlText.replaceAll(p.url, newUrl)
  } catch {
    return curlText
  }
}

/** Replace template username in Referer URL path and in `to=` body field. */
export function substituteUsernameInCurl(
  curlText: string,
  templateUser: string,
  newUser: string,
): string {
  if (!templateUser || templateUser === newUser) return curlText
  const e = escRe(templateUser)
  let out = curlText

  out = out.replace(
    new RegExp(`(https?://proxy\\.hidester\\.one/)${e}(\\?|')`, 'gi'),
    `$1${newUser}$2`,
  )

  out = out.replace(new RegExp(`(^|[?&])to=${e}(&|$)`, 'g'), `$1to=${newUser}$2`)

  return out
}
