import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { hidesterNodeForwardPlugin } from './hidesterNodeForwardPlugin'

const HIDESTER_ORIGIN = 'https://proxy.hidester.one'
/** Must match `HIDESTER_PROXY_REFERER_MIRROR` in `src/utils/parseCurl.ts`. */
const REFERER_MIRROR = 'x-hidester-proxy-referer'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), hidesterNodeForwardPlugin()],
  server: {
    proxy: {
      '/hidester-proxy': {
        target: HIDESTER_ORIGIN,
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/hidester-proxy/, ''),
        /**
         * `Origin` is a forbidden header in browser fetch — the client always
         * sends `http://localhost:5173`. Upstream often returns 403 unless the
         * request looks like same-origin traffic from Hidester.
         */
        configure(proxy) {
          proxy.on('proxyReq', (proxyReq, req) => {
            proxyReq.setHeader('origin', HIDESTER_ORIGIN)
            proxyReq.removeHeader('x-forwarded-host')
            proxyReq.removeHeader('x-forwarded-proto')

            const raw = req.headers[REFERER_MIRROR]
            const mirror = Array.isArray(raw) ? raw[0] : raw
            if (typeof mirror === 'string' && mirror.length > 0) {
              proxyReq.setHeader('referer', mirror)
              proxyReq.removeHeader(REFERER_MIRROR)
            }
          })
        },
      },
    },
  },
})
