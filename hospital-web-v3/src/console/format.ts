/** 展示层的格式化工具。只做「把已存在的值说清楚」，绝不补值、绝不美化缺失。 */

export const isEmpty = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

/** 缺失返回 undefined，让调用方显式选择「不显示」或「显示无证据」，而不是默认成 '-'。 */
export function text(v: unknown): string | undefined {
  if (isEmpty(v)) return undefined
  if (typeof v === 'object') {
    try { return JSON.stringify(v) } catch { return undefined }
  }
  return String(v).trim()
}

export function num(v: unknown): number | undefined {
  if (isEmpty(v)) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

export function bool(v: unknown): boolean | undefined {
  if (v === true || v === 1 || v === '1' || v === 'true') return true
  if (v === false || v === 0 || v === '0' || v === 'false') return false
  return undefined
}

/**
 * 布尔语义的唯一判断入口。
 * 关键：text(0) 会得到字符串 "0"，在 JS 里是真值——所以绝不能用 text() 判断 0/1 字段。
 */
export const isOn = (v: unknown): boolean => bool(v) === true

/** 后端时间可能是 ISO / 'yyyy-MM-dd HH:mm:ss' / epoch ms。解析不了就返回 undefined。 */
export function toDate(v: unknown): Date | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v
  if (typeof v === 'number') {
    const d = new Date(v < 1e12 ? v * 1000 : v)
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  const s = text(v)
  if (!s) return undefined
  // 纯日期串（work_date 这类 DATE 字段）必须按本地零点解析：
  // new Date('2026-12-12') 走的是 UTC，东八区会变成 08:00，候诊队列就会显示「08:00 上午」。
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') : s
  const d = new Date(normalized)
  return Number.isNaN(d.getTime()) ? undefined : d
}

const pad = (n: number) => String(n).padStart(2, '0')

export function clockTime(v: unknown): string | undefined {
  const d = toDate(v)
  if (!d) return undefined
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 短日期：候诊队列里只要「12-12」，年份在页头患者条上已经有了 */
export function shortDate(v: unknown): string | undefined {
  const d = toDate(v)
  if (!d) return undefined
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function calendarDate(v: unknown): string | undefined {
  const d = toDate(v)
  if (!d) return undefined
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 相对时间：只说「多久之前」，不说「是否可信」——那是 failKind 的职责。 */
export function relTime(v: unknown, now = Date.now()): string | undefined {
  const d = toDate(v)
  if (!d) return undefined
  const diff = now - d.getTime()
  if (diff < 0) return '刚刚'
  const min = Math.floor(diff / 60_000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day === 1) return '昨天'
  if (day < 30) return `${day} 天前`
  return calendarDate(v)
}

export function msLabel(ms: number | undefined): string | undefined {
  if (ms === undefined) return undefined
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
}

/** JSON 字符串美化；解析失败时原样返回，不吞掉证据。 */
export function prettyJson(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

/** 从 JSON 片段里挑一个人类可读的短标签，用于展开区标题旁的行内提示。 */
export function jsonHint(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>
      for (const key of ['name', 'title', 'department', 'doctor', 'slot', 'keyword', 'query', 'label']) {
        const v = text(obj[key])
        if (v) return v
      }
    }
    if (Array.isArray(parsed) && parsed.length) return `${parsed.length} 项`
  } catch {
    return undefined
  }
  return undefined
}
