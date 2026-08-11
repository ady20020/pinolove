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
 * (after skipping placeholder and any 1-based positions in skipPositions),
 * **200 ms** between requests. Paste in Console on `https://proxy.hidester.one`.
 */
export function generateInterestLoopFromBrowseCurl(
  browseCurl: string,
  delayMs = 200,
  skipPositions: number[] = [],
  skipContacted = false,
  skipPremium = false,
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
  const skipSet = skipPositions.filter(n => Number.isInteger(n) && n >= 1)

  const script = `// Hidester — GET browse → interest for each profile (${pause} ms between)
// Paste on https://proxy.hidester.one (Console). ${HIDESTER_ORIGIN}
// SKIP_POSITIONS: 1-based positions to skip in the filtered thumbdata list.

${THUMB_EXTRACT}
void (async () => {
  const browseUrl = ${JSON.stringify(browseUrl)};
  const browseHeaders = ${headersBrowseJson};
  const msgUrl = ${JSON.stringify(msgUrl)};
  const cpoParam = ${JSON.stringify(cpo)};
  const SKIP_POSITIONS = new Set(${JSON.stringify(skipSet)}); // 1-based positions to skip
  const SKIP_CONTACTED = ${skipContacted};
  const SKIP_PREMIUM = ${skipPremium};

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  async function profileCheck(username, cpo) {
    if (!SKIP_CONTACTED && !SKIP_PREMIUM) return { contacted: false, premium: false };
    var url = ${JSON.stringify(HIDESTER_ORIGIN)} + "/" + encodeURIComponent(username) + "?=" + Date.now() + "&__cpo=" + encodeURIComponent(cpo);
    try {
      var r = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "accept": "*/*", "ajaxy": "true", "content-length": "0", "x-requested-with": "XMLHttpRequest", "origin": ${JSON.stringify(HIDESTER_ORIGIN)} },
      });
      var html = await r.text();
      var contacted = false, premium = false;
      if (SKIP_CONTACTED) {
        var cm = html.match(/\\bconversation\\s*:\\s*\\[/);
        if (cm) { var ci = cm.index + cm[0].length; while (ci < html.length && /\\s/.test(html[ci])) ci++; contacted = html[ci] === "{"; }
      }
      if (SKIP_PREMIUM) { premium = html.indexOf("('#popular').show()") !== -1; }
      return { contacted, premium };
    } catch(e) { console.warn("Profile check error for", username, e); return { contacted: false, premium: false }; }
  }

  const resBrowse = await fetch(browseUrl, {
    method: "GET",
    credentials: "include",
    headers: browseHeaders,
  });
  const html = await resBrowse.text();
  if (!resBrowse.ok) console.warn("Browse HTTP", resBrowse.status, html.slice(0, 200));

  const td = extractThumbdata(html);
  const allRows = filterThumbsForSend(td ? td.thumbs : null);
  const rows = allRows.filter((_, i) => !SKIP_POSITIONS.has(i + 1));
  if (!rows.length) {
    console.warn("No rows to send interest after filtering" + (SKIP_POSITIONS.size ? " (skip positions: " + [...SKIP_POSITIONS].join(", ") + ")" : "") + ".");
    return;
  }

  for (const row of rows) {
    const name = (row.username && String(row.username).trim()) || "";
    if (!name) continue;
    if (SKIP_CONTACTED || SKIP_PREMIUM) {
      const chk = await profileCheck(name, cpoParam);
      if (chk.contacted) { console.log("SKIP (already contacted):", name); continue; }
      if (chk.premium) { console.log("SKIP (premium/popular):", name); continue; }
    }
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
 * 2) Same browse curl + built-in message body — `hased` → `ufmcode`, first-row `to=`
 * (skipping any 1-based positions in skipPositions), wait **10 min 2 s** between rounds.
 */
export function generateMessageLoopFromBrowseCurl(
  browseCurl: string,
  intervalMs = DEFAULT_MESSAGE_INTERVAL_MS,
  skipPositions: number[] = [],
  skipContacted = false,
  skipPremium = false,
): ProxyScriptResult {
  const msgCurl = defaultMessageMessengerCurlTemplate('Liya149')
  return generateMessageAutomationScript(
    browseCurl.trim(),
    msgCurl,
    intervalMs,
    skipPositions,
    skipContacted,
    skipPremium,
  )
}
