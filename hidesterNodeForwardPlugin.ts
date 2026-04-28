import type { PreviewServer, ViteDevServer } from 'vite'
import { HIDESTER_ORIGIN } from './src/config/hidesterUrls'
import { buildHidesterUpstreamHeaders } from './hidesterCookieNormalize'

const HIDESTER = HIDESTER_ORIGIN

function registerHidesterForward(
  middlewares: ViteDevServer['middlewares'],
) {
  middlewares.use((req, res, next) => {
    const pathname = (req.url ?? '').split('?')[0] ?? ''
    if (pathname !== '/api/hidester-forward') {
      next()
      return
    }

    if (req.method !== 'POST') {
      res.statusCode = 405
      res.setHeader('Allow', 'POST')
      res.end('POST only')
      return
    }

    const chunks: Buffer[] = []
    req.on('data', (c: Buffer | string) => {
      chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
    })
    req.on('end', () => {
      void (async () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8')
          const json = JSON.parse(raw) as {
            pathAndQuery?: string
            method?: string
            headers?: Record<string, string>
            body?: string
          }

          const pq = json.pathAndQuery ?? ''
          if (!pq.startsWith('/') || pq.includes('..')) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'invalid pathAndQuery' }))
            return
          }

          const url = `${HIDESTER}${pq}`
          const headers = buildHidesterUpstreamHeaders(
            json.headers ?? {},
            HIDESTER,
          )

          const method = (json.method ?? 'GET').toUpperCase()
          const upstream = await fetch(url, {
            method,
            headers,
            body:
              method === 'POST' && json.body !== undefined ? json.body : undefined,
            redirect: 'manual',
          })
          const body = await upstream.text()
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(
            JSON.stringify({
              status: upstream.status,
              statusText: upstream.statusText,
              body,
            }),
          )
        } catch (e) {
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(
              JSON.stringify({
                error: e instanceof Error ? e.message : String(e),
              }),
            )
          }
        }
      })()
    })
  })
}

export function hidesterNodeForwardPlugin() {
  return {
    name: 'hidester-node-forward',
    enforce: 'pre' as const,
    configureServer(server: ViteDevServer) {
      registerHidesterForward(server.middlewares)
    },
    configurePreviewServer(server: PreviewServer) {
      registerHidesterForward(server.middlewares)
    },
  }
}
