export type QueryParams = Record<string, unknown>

const API_ROOT = '/v2/api'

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

async function request<T>(path: string, init: RequestInit = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    credentials: 'include',
    ...init,
    headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) }
  })
  const body = await response.json().catch(() => null) as { code?: number; msg?: string; data?: T } | null
  if (!response.ok || !body || body.code !== 200) {
    throw new ApiError(body?.msg || `请求失败（${response.status}）`, response.status)
  }
  return body.data as T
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
  async stream(path: string, payload: unknown, onData: (data: string) => void, signal?: AbortSignal) {
    const response = await fetch(`${API_ROOT}${path}`, {
      method: 'POST', credentials: 'include',
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal
    })
    if (!response.ok || !response.body) throw new ApiError(`流式请求失败（${response.status}）`, response.status)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = events.pop() || ''
      for (const event of events) {
        const line = event.split(/\r?\n/).find(item => item.startsWith('data:'))
        if (!line) continue
        const data = line.slice(5).trimStart()
        if (data !== '[DONE]') onData(data)
      }
    }
  }
}
