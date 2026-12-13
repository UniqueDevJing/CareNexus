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

/** 双提交 CSRF：从 XSRF-TOKEN cookie 读值，写请求回送 X-XSRF-TOKEN 头。 */
function csrfToken() {
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

async function ensureCsrf() {
  if (!csrfToken()) {
    await fetch(`${API_ROOT}/auth/csrf`, { credentials: 'include' }).catch(() => null)
  }
  return csrfToken()
}

/** Access cookie 过期时用 HttpOnly refresh cookie 换新，前端不接触任何令牌内容。 */
function refreshSession() {
  if (!refreshing) {
    refreshing = ensureCsrf().then(token =>
      fetch(`${API_ROOT}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: token ? { 'X-XSRF-TOKEN': token } : undefined
      })
    )
      .then(response => response.ok)
      .catch(() => false)
      .finally(() => { refreshing = null })
  }
  return refreshing
}

const AUTH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh'])

async function request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (init.body && !isForm) headers['Content-Type'] = 'application/json'
  const method = (init.method || 'GET').toUpperCase()
  if (method !== 'GET' && path !== '/auth/login' && path !== '/auth/register') {
    const token = await ensureCsrf()
    if (token) headers['X-XSRF-TOKEN'] = token
  }
  const response = await fetch(`${API_ROOT}${path}`, {
    credentials: 'include',
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }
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

function parseEvent(block: string): { event: string; data: string } | null {
  let eventName = 'message'
  const dataLines: string[] = []
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) eventName = line.slice(6).trim() || 'message'
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''))
  }
  if (!dataLines.length) return null
  return { event: eventName, data: dataLines.join('\n') }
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
  upload<T>(path: string, formData: FormData, params?: QueryParams) {
    return request<T>(`${path}${queryString(params)}`, {
      method: 'POST',
      body: formData
    })
  },
  async stream(
    path: string,
    payload: unknown,
    onData: (data: string) => void,
    signal?: AbortSignal,
    retried = false,
    onEvent?: (event: string, data: string) => void
  ): Promise<void> {
    const timeout = AbortSignal.timeout(STREAM_TIMEOUT_MS)
    const csrf = await ensureCsrf()
    const response = await fetch(`${API_ROOT}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-XSRF-TOKEN': csrf } : {})
      },
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    })
    if (!response.ok || !response.body) {
      if (response.status === 401 && !retried && await refreshSession()) {
        return api.stream(path, payload, onData, signal, true, onEvent)
      }
      if (response.status === 401) window.dispatchEvent(new Event('carenexus:session-expired'))
      throw new ApiError(`流式请求失败（${response.status}）`, response.status)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const consume = (block: string) => {
      const parsed = parseEvent(block)
      if (!parsed || parsed.data === '[DONE]') return
      if (parsed.event !== 'message') {
        onEvent?.(parsed.event, parsed.data)
      } else {
        onData(parsed.data)
      }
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
