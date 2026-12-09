export type QueryParams = Record<string, unknown>

const API_ROOT = '/v2/api'
const STREAM_TIMEOUT_MS = 90_000

export class ApiError extends Error {
  constructor(message: string, public status = 0) {
    super(message)
    this.name = 'ApiError'
  }
}

function queryString(params?: QueryParams) {
  if (!params) return ''
  const query = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
  })
  const encoded = query.toString()
  return encoded ? `?${encoded}` : ''
}

let refreshing: Promise<boolean> | null = null

/** Access cookie 过期时用 HttpOnly refresh cookie 换新，前端不接触任何令牌内容。 */
function refreshSession() {
  if (!refreshing) {
    refreshing = fetch(`${API_ROOT}/auth/refresh`, { method: 'POST', credentials: 'include' })
      .then(response => response.ok)
      .catch(() => false)
      .finally(() => { refreshing = null })
  }
  return refreshing
}

const AUTH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh'])

async function request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const response = await fetch(`${API_ROOT}${path}`, {
    credentials: 'include',
    ...init,
    headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) }
  })
  if (response.status === 401 && !retried && !AUTH_PATHS.has(path) && await refreshSession()) {
    return request<T>(path, init, true)
  }
  const body = await response.json().catch(() => null) as { code?: number; msg?: string; data?: T } | null
  if (!response.ok || !body || body.code !== 200) {
    if (response.status === 401) window.dispatchEvent(new Event('carenexus:session-expired'))
    throw new ApiError(body?.msg || `请求失败（${response.status}）`, response.status)
  }
  return body.data as T
}

function parseEvent(block: string) {
  const data = block.split(/\r?\n/)
    .filter(line => line.startsWith('data:'))
    .map(line => line.slice(5).replace(/^ /, ''))
  return data.length ? data.join('\n') : null
}

export const api = {
  get<T>(path: string, params?: QueryParams) {
    return request<T>(`${path}${queryString(params)}`)
  },
  post<T>(path: string, payload?: unknown, params?: QueryParams) {
    return request<T>(`${path}${queryString(params)}`, {
      method: 'POST',
      body: payload === undefined ? undefined : JSON.stringify(payload)
    })
  },
  async stream(path: string, payload: unknown, onData: (data: string) => void, signal?: AbortSignal, retried = false): Promise<void> {
    // 服务端 SseEmitter 60 秒超时；客户端必须更晚放弃，否则会把正常收尾当成失败。
    const timeout = AbortSignal.timeout(STREAM_TIMEOUT_MS)
    const response = await fetch(`${API_ROOT}${path}`, {
      method: 'POST', credentials: 'include',
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    })
    if (!response.ok || !response.body) {
      if (response.status === 401 && !retried && await refreshSession()) return api.stream(path, payload, onData, signal, true)
      if (response.status === 401) window.dispatchEvent(new Event('carenexus:session-expired'))
      throw new ApiError(`流式请求失败（${response.status}）`, response.status)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const consume = (block: string) => {
      const data = parseEvent(block)
      if (data && data !== '[DONE]') onData(data)
    }
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = events.pop() || ''
        events.forEach(consume)
      }
      buffer += decoder.decode()
      if (buffer.trim()) consume(buffer)
    } finally {
      reader.releaseLock()
    }
  }
}
