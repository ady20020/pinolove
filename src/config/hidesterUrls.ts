/** Hidester proxy front (PinaLove is loaded behind `__cpo`). */
export const HIDESTER_ORIGIN = 'https://proxy.hidester.one' as const

/**
 * `__cpo` for www.pinalove.com (base64 of `https://www.pinalove.com`).
 * Messenger: `/nt/messenger.php?__cpo=…`
 */
export const PINALOVE_CPO_B64 = 'aHR0cHM6Ly93d3cucGluYWxvdmUuY29t' as const

export function hidesterMessengerUrl(): string {
  return `${HIDESTER_ORIGIN}/nt/messenger.php?__cpo=${PINALOVE_CPO_B64}`
}

export function hidesterBrowseUrl(): string {
  return `${HIDESTER_ORIGIN}/browse.php?__cpo=${PINALOVE_CPO_B64}`
}

/** Profile / referer style URL on the proxy (username is a path segment). */
export function hidesterProfileUrl(username: string): string {
  const safe = username.replace(/[^\w-]/g, '')
  const u = safe || 'ExampleUser'
  return `${HIDESTER_ORIGIN}/${u}?__cpo=${PINALOVE_CPO_B64}`
}

/**
 * `encodeURIComponent` does not encode `'`. Single-quoted curl `--data-raw '…'`
 * would end early (e.g. `I'd` breaks parseCurl and shells). Use this before
 * wrapping form bodies in `'…'` for generated curl text.
 */
export function escapeApostropheForSingleQuotedCurlBody(s: string): string {
  return s.replace(/'/g, '%27')
}

/** Starter curl when PinaLove is blocked — only add your `-b 'cookie: …'` from DevTools. */
export function defaultMessengerCurlTemplate(username: string): string {
  const mu = hidesterMessengerUrl()
  const ref = hidesterProfileUrl(username)
  return [
    `curl '${mu}' \\`,
    `  -H 'accept: */*' \\`,
    `  -H 'content-type: application/x-www-form-urlencoded; charset=UTF-8' \\`,
    `  -H 'referer: ${ref}' \\`,
    `  -H 'x-requested-with: XMLHttpRequest' \\`,
    `  --data-raw 'to=${username}&type=interest&sip=1'`,
  ].join('\n')
}

/**
 * Default **message** POST (type=message) for generated Hidester console scripts. Edit
 * here to change the copy users send when you only paste a browse curl on the site.
 */
export const DEFAULT_LOOK_MESSAGE = `Hey 😊
I came across your profile and thought I'd reach out.
I'm currently in Dubai, working in IT for a healthcare company.
How's your week been?

By the way, if you're more comfortable on WhatsApp: +971521006535`

export function defaultMessageMessengerCurlTemplate(username: string): string {
  const mu = hidesterMessengerUrl()
  const ref = hidesterProfileUrl(username)
  const raw = escapeApostropheForSingleQuotedCurlBody(
    [
      `to=${encodeURIComponent(username)}`,
      `msg=${encodeURIComponent(DEFAULT_LOOK_MESSAGE)}`,
      'type=message',
      'sip=1',
      'ufmcode=',
    ].join('&'),
  )
  return [
    `curl '${mu}' \\`,
    `  -H 'accept: */*' \\`,
    `  -H 'accept-language: en-US,en;q=0.9' \\`,
    `  -H 'content-type: application/x-www-form-urlencoded; charset=UTF-8' \\`,
    `  -H 'origin: ${HIDESTER_ORIGIN}' \\`,
    `  -H 'referer: ${ref}' \\`,
    `  -H 'x-requested-with: XMLHttpRequest' \\`,
    `  --data-raw '${raw}'`,
  ].join('\n')
}
