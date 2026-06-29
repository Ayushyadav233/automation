const NETWORK_ERROR_PATTERNS = [
  'fetch failed', 'failed to fetch',
  'network', 'Network',
  'econnreset', 'econnrefused', 'enotfound', 'etimedout', 'eai_again',
  'socket hang up', 'aborted', 'socket disconnected',
  'abort', 'abortError',
  'invalid json body', 'unexpected token', 'body is unusable',
  'connection', 'Connection', 'internet', 'Internet', 'dns', 'DNS',
]

function isNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  const msg = err.message.toLowerCase()
  return NETWORK_ERROR_PATTERNS.some(pattern => msg.includes(pattern.toLowerCase()))
}

function isServerError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return /5\d{2}|429|rate.limit|too many requests|server error|service unavailable|busy|overloaded|timeout/i.test(err.message)
}

export function isRetryableError(err: unknown): boolean {
  return isNetworkError(err) || isServerError(err)
}

function delayMs(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms))
}

function calcBackoff(attempt: number, baseMs: number, maxMs: number): number {
  const exp = Math.min(baseMs * Math.pow(2, attempt - 1), maxMs)
  const jitter = Math.random() * 0.3 * exp
  return Math.round(exp + jitter)
}

export interface RetryOpts {
  label?: string
  maxRetries?: number
  baseDelay?: number
  maxDelay?: number
  onRetry?: (attempt: number, err: unknown, delay: number) => void
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts?: RetryOpts,
): Promise<T> {
  const label = opts?.label ?? ''
  const baseDelay = opts?.baseDelay ?? 2000
  const maxDelay = opts?.maxDelay ?? 120_000
  const maxRetries = opts?.maxRetries ?? 5
  const tag = label ? `[${label}] ` : ''

  let attempt = 0

  while (true) {
    attempt++
    try {
      return await fn()
    } catch (err) {
      const isNet = isNetworkError(err)
      const isServ = isServerError(err)
      if (!isNet && !isServ) throw err

      if (attempt >= maxRetries && !isNet) throw err

      const prefix = isNet ? '🌐' : '⚠️'
      const delay = calcBackoff(attempt, baseDelay, maxDelay)
      const errMsg = err instanceof Error ? err.message : String(err)
      console.log(`${tag}${prefix} attempt ${attempt} failed, retrying in ${delay}ms: ${errMsg.slice(0, 150)}`)

      if (opts?.onRetry) opts.onRetry(attempt, err, delay)

      await delayMs(delay)
    }
  }
}
