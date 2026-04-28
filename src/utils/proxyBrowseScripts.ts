import {
  defaultMessageMessengerCurlTemplate,
  defaultMessengerCurlTemplate,
  HIDESTER_ORIGIN,
} from '../config/hidesterUrls'
import { generateMessageAutomationScript } from './generateMessageAutomationScript'
import type { ParsedCurl } from './parseCurl'
import { parseCurl } from './parseCurl'

/** Thumbnail list + filter placeholders (Hidester console, same as extractThumbdata). */
const THUMB_EXTRACT = String.raw`
function parseThumbdataObjectLiteral(slice) {
  try {
    var obj = new Function("return (" + slice + ")")();
    if (obj && typeof obj === "object" && Array.isArray(obj.thumbs)) return obj;
  } catch (e) {}
  return null;
}
function extractThumbdata(html) {
  var marker = /var\s+thumbdata\s*=\s*/i;
  var m = html.match(marker);
  if (!m || m.index === undefined) return null;
  var i = m.index + m[0].length;
  while (i < html.length && /\s/.test(html[i])) i++;
  if (html[i] !== "{") return null;
  var start = i;
  var depth = 0;
  for (; i < html.length; i++) {
    var c = html[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) {
        var slice = html.slice(start, i + 1);
        try {
          var o = JSON.parse(slice);
          if (o && Array.isArray(o.thumbs)) return o;
        } catch (e) {
          var lit = parseThumbdataObjectLiteral(slice);
          if (lit && lit.thumbs && lit.thumbs.length) return lit;
        }
        return null;
      }
    }
  }
  return null;
}
function filterThumbsForSend(thumbs) {
  if (!thumbs || !thumbs.length) return [];
  if (thumbs[0].userid === "1000000" || thumbs[0].userid === "999999")
    return thumbs.slice(1);
  return thumbs;
}
`

function isHidester(u: string): boolean {
  try {
    return new URL(u).hostname === 'proxy.hidester.one'
  } catch {
    return false
  }
}

function headersForHidesterGet(parsed: ParsedCurl): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of [
    'accept',
    'accept-language',
    'x-requested-with',
    'referer',
  ] as const) {
    const v = parsed.headers[k]
    if (v) out[k] = v
  }
  const ua = parsed.headers['user-agent']
  if (ua) out['user-agent'] = ua
  return out
}

function extractCpoFromUrl(u: string): string {
  try {
    return new URL(u).searchParams.get('__cpo') ?? ''
  } catch {
    return ''
  }
}

export type ProxyScriptResult =
  | { ok: true; script: string }
  | { ok: false; error: string }

/**
 * 1) GET browse (your curl) → `thumbdata` → send **interest** to every profile row
 * (after skipping placeholder), **200 ms** between requests. Paste in Console on
 * `https://proxy.hidester.one`.
 */
export function generateInterestLoopFromBrowseCurl(
  browseCurl: string,
  delayMs = 200,
): ProxyScriptResult {
  const b = parseCurl(browseCurl.trim())
  if (!b) return { ok: false, error: 'Could not parse browse curl.' }
  if (b.method !== 'GET') return { ok: false, error: 'Browse curl must be GET.' }
  if (!isHidester(b.url)) {
    return { ok: false, error: 'Browse URL must be https://proxy.hidester.one/…' }
  }

  const m = parseCurl(defaultMessengerCurlTemplate('Liya149'))
  if (!m?.url) return { ok: false, error: 'Internal: interest template' }

  const cpo = extractCpoFromUrl(b.url) || extractCpoFromUrl(m.url)
  const msgUrl = (() => {
    try {
      const u = new URL(m.url)
      u.searchParams.set('__cpo', cpo)
      return u.toString()
    } catch {
      return m.url
    }
  })()

  const browseUrl = b.url
  const browseHeaders = headersForHidesterGet(b)
  const headersBrowseJson = JSON.stringify(browseHeaders, null, 2)
    .split('\n')
    .join('\n  ')
  const pause = Math.max(0, Math.min(60_000, Math.floor(delayMs)))

  const script = `// Hidester — GET browse → interest for each profile (${pause} ms between)
// Paste on https://proxy.hidester.one (Console). ${HIDESTER_ORIGIN}

${THUMB_EXTRACT}
void (async () => {
  const browseUrl = ${JSON.stringify(browseUrl)};
  const browseHeaders = ${headersBrowseJson};
  const msgUrl = ${JSON.stringify(msgUrl)};
  const cpoParam = ${JSON.stringify(cpo)};

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  const resBrowse = await fetch(browseUrl, {
    method: "GET",
    credentials: "include",
    headers: browseHeaders,
  });
  const html = await resBrowse.text();
  if (!resBrowse.ok) console.warn("Browse HTTP", resBrowse.status, html.slice(0, 200));

  const td = extractThumbdata(html);
  const rows = filterThumbsForSend(td ? td.thumbs : null);
  if (!rows.length) {
    console.warn("No rows to message after filtering.");
    return;
  }

  for (const row of rows) {
    const name = (row.username && String(row.username).trim()) || "";
    if (!name) continue;
    const body = "to=" + encodeURIComponent(name) + "&type=interest&sip=1";
    const res = await fetch(msgUrl, {
      method: "POST",
      credentials: "include",
      referrer:
        ${JSON.stringify(`${HIDESTER_ORIGIN}/`)} +
        encodeURIComponent(name) +
        "?__cpo=" +
        encodeURIComponent(cpoParam),
      headers: {
        accept: "*/*",
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
        "x-requested-with": "XMLHttpRequest",
      },
      body,
    });
    const t = await res.text();
    console.log(name, res.status, t.slice(0, 100));
    await delay(${pause});
  }
  console.log("Done — interest for", rows.length, "usernames");
})();
`
  // Remove unused `interestPostHeaders` if tree-shake - it was for reference; actually remove dead code from file - the function interestPostHeaders is unused, delete it
  return { ok: true, script }
}

/** 10 min + 2 s between message rounds. */
export const DEFAULT_MESSAGE_INTERVAL_MS = 10 * 60 * 1000 + 2 * 1000

/**
 * 2) Same browse curl + built-in message body — `hased` → `ufmcode`, 2nd row `to=`,
 * wait **10 min 2 s** between rounds. Reuses the message route logic.
 */
export function generateMessageLoopFromBrowseCurl(
  browseCurl: string,
  intervalMs = DEFAULT_MESSAGE_INTERVAL_MS,
): ProxyScriptResult {
  const msgCurl = defaultMessageMessengerCurlTemplate('Liya149')
  return generateMessageAutomationScript(
    browseCurl.trim(),
    msgCurl,
    intervalMs,
  )
}
