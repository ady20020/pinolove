export type Thumb = {
  avatar: string
  username: string
  la?: string
  chatid?: string
  userid: string
  age?: string
  faceverified?: number
  city?: string
  offline?: number
  newmember?: number
  ispop?: number
}

export type Thumbdata = { thumbs: Thumb[] }

function parseThumbdataObjectLiteral(slice: string): Thumbdata | null {
  try {
    const obj = new Function(`return (${slice})`)() as unknown
    if (
      obj &&
      typeof obj === 'object' &&
      'thumbs' in obj &&
      Array.isArray((obj as Thumbdata).thumbs)
    ) {
      return obj as Thumbdata
    }
  } catch {
    return null
  }
  return null
}

/**
 * Extract `var thumbdata = { ... };` from HTML/JS fragment (brace-balanced).
 * Supports strict JSON or JS object literals (unquoted keys) as returned by the site.
 */
export function extractThumbdata(html: string): Thumbdata | null {
  const marker = /var\s+thumbdata\s*=\s*/i
  const m = html.match(marker)
  if (!m || m.index === undefined) return null

  let i = m.index + m[0].length
  while (i < html.length && /\s/.test(html[i])) i++
  if (html[i] !== '{') return null

  const start = i
  let depth = 0
  for (; i < html.length; i++) {
    const c = html[i]
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) {
        const slice = html.slice(start, i + 1)
        try {
          const obj = JSON.parse(slice) as Thumbdata
          if (obj && Array.isArray(obj.thumbs)) return obj
        } catch {
          const lit = parseThumbdataObjectLiteral(slice)
          if (lit?.thumbs?.length) return lit
        }
        return null
      }
    }
  }
  return null
}

/** Drop synthetic first-row placeholder (userid 1000000 or 999999). */
export function filterDisplayThumbs(thumbs: Thumb[]): Thumb[] {
  if (!thumbs.length) return thumbs
  const [first, ...rest] = thumbs
  if (first.userid === '1000000' || first.userid === '999999') return rest
  return thumbs
}
