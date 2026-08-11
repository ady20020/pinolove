import { HIDESTER_ORIGIN } from '../config/hidesterUrls'
import type { ParsedCurl } from './parseCurl'
import { parseCurl } from './parseCurl'

/** JS pasted into the Hidester tab console — same logic as `extractThumbdata.ts`. */
const THUMBDATA_RUNTIME = String.raw`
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
/**
 * Picks the first valid entry from thumbs (after filtering placeholder rows),
 * skipping any 1-based positions present in skipSet.
 */
function pickFirstValidEntry(thumbs, skipSet) {
  if (!thumbs || !thumbs.length) return null;
  var filtered = thumbs;
  if (filtered.length && (filtered[0].userid === "1000000" || filtered[0].userid === "999999")) {
    filtered = filtered.slice(1);
  }
  for (var i = 0; i < filtered.length; i++) {
    if (skipSet && skipSet.has(i + 1)) continue; // skip 1-based position
    var entry = filtered[i];
    if (entry && entry.username) {
      return {
        username: String(entry.username).trim(),
        chatid: entry.chatid != null ? String(entry.chatid).trim() : "",
      };
    }
  }
  return null;
}
/* Browse HTML: hased / ufmcode token → messenger POST ufmcode= */
function extractHasedToken(html) {
  if (!html || typeof html !== "string") return null;
  var tries = [
    /(?:var|let|const)\s+hased\s*=\s*"([^"]+)"/i,
    /(?:var|let|const)\s+hased\s*=\s*'([^']+)'/i,
    /hased\s*=\s*"([^"]+)"/i,
    /hased\s*=\s*'([^']+)'/i,
    /var\s+hased\s*=\s*['"]([^'"]+)['"]\s*;?/i,
  ];
  for (var i = 0; i < tries.length; i++) {
    var m = html.match(tries[i]);
    if (m && m[1]) {
      var v = String(m[1]).trim();
      if (v.length >= 8) return v;
    }
  }
  return null;
}
`

function headersForHidesterGet(parsed: ParsedCurl): Record<string, string> {
  const out: Record<string, string> = {}
  const keys = [
    'accept',
    'accept-language',
    'x-requested-with',
    'referer',
  ] as const
  for (const k of keys) {
    const v = parsed.headers[k]
    if (v) out[k] = v
  }
  const ua = parsed.headers['user-agent']
  if (ua) out['user-agent'] = ua
  return out
}

function headersForHidesterMessengerPost(parsed: ParsedCurl): Record<string, string> {
  const out: Record<string, string> = {}
  const copy = [
    'content-type',
    'accept',
    'accept-language',
    'origin',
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

function extractCpo(url: string): string {
  try {
    return new URL(url).searchParams.get('__cpo') ?? ''
  } catch {
    return ''
  }
}

function messengerUrlWithCpo(url: string, cpo: string): string {
  if (!cpo) return url
  try {
    const u = new URL(url)
    u.searchParams.set('__cpo', cpo)
    return u.toString()
  } catch {
    return url
  }
}

function isHidester(u: string): boolean {
  try {
    return new URL(u).hostname === 'proxy.hidester.one'
  } catch {
    return false
  }
}

export type MessageAutomationScriptResult =
  | { ok: true; script: string }
  | { ok: false; error: string }

/**
 * Console script for https://proxy.hidester.one — each round: GET browse HTML,
 * read `var hased = '…'` → `ufmcode=`, read `thumbdata` → first-row `to=`
 * (skipping any 1-based positions in skipPositions), POST messenger
 * (same `msg=` as template), wait `intervalMs`, repeat.
 * Set `window.__stopMsgAutoLoop = true` to stop between rounds.
 */
export function generateMessageAutomationScript(
  browseCurl: string,
  messengerCurl: string,
  intervalMs: number,
  skipPositions: number[] = [],
  skipContacted = false,
  skipPremium = false,
): MessageAutomationScriptResult {
  const b = parseCurl(browseCurl.trim())
  if (!b) return { ok: false, error: 'Could not parse browse curl.' }
  if (b.method !== 'GET') return { ok: false, error: 'Browse curl must be GET.' }
  if (!isHidester(b.url))
    return { ok: false, error: 'Browse URL must be https://proxy.hidester.one/…' }

  const m = parseCurl(messengerCurl.trim())
  if (!m) return { ok: false, error: 'Could not parse messenger curl.' }
  if (m.method !== 'POST' || m.body === undefined)
    return { ok: false, error: 'Messenger curl must be POST with a body (--data-raw).' }
  if (!isHidester(m.url))
    return { ok: false, error: 'Messenger URL must be https://proxy.hidester.one/…' }
  if (!/(^|&)to=/.test(m.body))
    return { ok: false, error: 'Messenger body must include to=…' }

  const browseUrl = b.url
  const browseHeaders = headersForHidesterGet(b)
  const cpo = extractCpo(b.url) || extractCpo(m.url)
  const msgUrl = messengerUrlWithCpo(m.url, cpo)
  const msgBodyTemplate = m.body
  const msgHeaders = headersForHidesterMessengerPost(m)

  const headersBrowseJson = JSON.stringify(browseHeaders, null, 2)
    .split('\n')
    .join('\n  ')
  const headersMsgJson = JSON.stringify(msgHeaders, null, 2)
    .split('\n')
    .join('\n  ')

  const interval = Math.max(1_000, Math.min(86_400_000, Math.floor(intervalMs)))

  const skipSet = skipPositions.filter(n => Number.isInteger(n) && n >= 1)

  const script = `// Hidester — browse → hased→ufmcode + first-row to= → messenger POST → repeat
// Paste on a tab whose origin is ${HIDESTER_ORIGIN} (logged in).
// Each round: GET browse HTML → read hased token for ufmcode= → read thumbdata → pick first user not in SKIP_POSITIONS.
// SKIP_POSITIONS: 1-based positions to skip (e.g. [1,2,6] skips positions 1, 2, 6 in the filtered thumbdata list).
// If you see "SKIP: no hased" the browse response had no token — use the same browse.php XHR curl you see in Network.
// Messenger __cpo matches browse curl when browse had __cpo.
// Stop: set window.__stopMsgAutoLoop = true (checked after each wait).
// Note: background tabs may delay timers; keep the tab open.

${THUMBDATA_RUNTIME}
void (async () => {
  const INTERVAL_MS = ${interval};
  const SKIP_POSITIONS = new Set(${JSON.stringify(skipSet)}); // 1-based positions to skip
  const SKIP_CONTACTED = ${skipContacted};
  const SKIP_PREMIUM = ${skipPremium};
  const browseUrl = ${JSON.stringify(browseUrl)};
  const browseHeaders = ${headersBrowseJson};
  const msgUrl = ${JSON.stringify(msgUrl)};
  const msgHeaders = ${headersMsgJson};
  const bodyTemplate = ${JSON.stringify(msgBodyTemplate)};
  const cpoParam = ${JSON.stringify(cpo)};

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

  function refererForUser(username) {
    return (
      "${HIDESTER_ORIGIN}/" +
      encodeURIComponent(username) +
      "?__cpo=" +
      encodeURIComponent(cpoParam)
    );
  }

  function bodyForUser(username, token, chatid) {
    var b = bodyTemplate.replace(
      /(^|[?&])to=[^&]*/,
      "$1to=" + encodeURIComponent(username),
    );
    if (token) {
      if (/[&?]ufmcode=/i.test(b)) {
        b = b.replace(/(^|[?&])ufmcode=[^&]*/i, "$1ufmcode=" + encodeURIComponent(token));
      } else {
        b = b + (b.length ? "&" : "") + "ufmcode=" + encodeURIComponent(token);
      }
    }
    if (chatid) {
      if (/[&?]chatid=/i.test(b)) {
        b = b.replace(/(^|[?&])chatid=[^&]*/i, "$1chatid=" + encodeURIComponent(chatid));
      } else {
        b = b + (b.length ? "&" : "") + "chatid=" + encodeURIComponent(chatid);
      }
    }
    return b;
  }

  while (!window.__stopMsgAutoLoop) {
    try {
      const br = await fetch(browseUrl, {
        method: "GET",
        credentials: "include",
        headers: browseHeaders,
      });
      const html = await br.text();
      if (!br.ok) console.warn("Browse HTTP", br.status, html.slice(0, 120));
      const token = extractHasedToken(html);
      const td = extractThumbdata(html);
      let entry = null;
      if (td && td.thumbs) {
        let cands = td.thumbs;
        if (cands.length && (cands[0].userid === "1000000" || cands[0].userid === "999999")) {
          cands = cands.slice(1);
        }
        for (let pi = 0; pi < cands.length; pi++) {
          if (SKIP_POSITIONS.has(pi + 1)) continue;
          const cand = cands[pi];
          if (!cand || !cand.username) continue;
          const candName = String(cand.username).trim();
          if (!candName) continue;
          if (SKIP_CONTACTED || SKIP_PREMIUM) {
            const chk = await profileCheck(candName, cpoParam);
            if (chk.contacted) { console.log("SKIP (already contacted):", candName); continue; }
            if (chk.premium) { console.log("SKIP (premium/popular):", candName); continue; }
          }
          entry = { username: candName, chatid: cand.chatid != null ? String(cand.chatid).trim() : "" };
          break;
        }
      }
      const user = entry ? entry.username : null;
      const chatid = entry && entry.chatid ? entry.chatid : "";
      if (!user) {
        console.warn("No username from browse (no thumbdata or empty thumbs).");
      } else if (!token) {
        console.error(
          "SKIP messenger:",
          user,
          "— no hased token in browse HTML (empty ufmcode → 3notsent). Re-copy browse curl from the same tab after a search, or check response includes hased=",
        );
        console.warn("Browse body sample:", html.slice(0, 400));
      } else {
        const body = bodyForUser(user, token, chatid);
        const res = await fetch(msgUrl, {
          method: "POST",
          credentials: "include",
          referrer: refererForUser(user),
          headers: msgHeaders,
          body,
        });
        const t = await res.text();
        if (/notsent|error|fail/i.test(t) && res.status === 200) {
          console.warn(
            "Messenger 200 but body looks rejected:",
            t.slice(0, 200),
            "Compare POST fields with Copy as cURL from a manual type=message in the same tab (limits, blocked user, or copy rules can still return notsent).",
          );
        }
        console.log(
          new Date().toISOString(),
          user,
          "ufmcode ok",
          "messenger",
          res.status,
          t.slice(0, 160),
        );
      }
    } catch (e) {
      console.error("Round error", e);
    }
    if (window.__stopMsgAutoLoop) break;
    console.log("Sleeping ms", INTERVAL_MS, "(set window.__stopMsgAutoLoop = true to stop)");
    await delay(INTERVAL_MS);
  }
  console.log("Message auto loop stopped.");
})();
`

  return { ok: true, script }
}
