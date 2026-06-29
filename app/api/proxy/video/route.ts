import { NextRequest } from 'next/server'
import { withRetry } from '@/app/lib/retry'

const API_KEY = process.env.OPENROUTER_API_KEY || ''

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const url = searchParams.get('url')

  if (!url) {
    return new Response('Missing url parameter', { status: 400 })
  }

  if (!url.startsWith('https://openrouter.ai/')) {
    return new Response('Only OpenRouter URLs may be proxied', { status: 403 })
  }

  try {
    const headers: HeadersInit = {
      Authorization: `Bearer ${API_KEY}`,
    }
    const range = request.headers.get('range')
    if (range) headers['Range'] = range

    const upstream = await withRetry(async () => {
      const res = await fetch(url, { headers })

      if (!res.ok && res.status !== 206) {
        const text = await res.text()
        throw new Error(`Upstream error ${res.status}: ${text}`)
      }

      return res
    }, { label: 'videoProxy', baseDelay: 2000, maxDelay: 30000, maxRetries: 5 })

    const responseHeaders = new Headers()
    const ct = upstream.headers.get('content-type')
    if (ct) responseHeaders.set('Content-Type', ct)
    const cl = upstream.headers.get('content-length')
    if (cl) responseHeaders.set('Content-Length', cl)
    const cr = upstream.headers.get('content-range')
    if (cr) responseHeaders.set('Content-Range', cr)
    responseHeaders.set('Cache-Control', 'private, max-age=3600')
    responseHeaders.set('Access-Control-Allow-Origin', '*')

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    return new Response(`Proxy fetch failed: ${msg}`, { status: 500 })
  }
}
