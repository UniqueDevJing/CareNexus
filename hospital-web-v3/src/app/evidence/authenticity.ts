import { parseServerTime } from '../../lib/types'

/**
 * 第五支柱「真实性」：把内部状态与原始时间戳翻译成患者可理解的叙述。
 * 复用 lib/types 已有的 parseServerTime 与医院时区约定，不重复实现时间解析。
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** 相对时间文案：避免「等待 42319 分钟」这类穿帮表达 */
export function relativeTime(value: unknown, now = Date.now()): string {
  const target = parseServerTime(value)
  if (!Number.isFinite(target)) return '时间未知'
  const elapsed = Math.max(0, now - target)
  if (elapsed < MINUTE) return '刚刚'
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} 分钟前`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)} 小时前`
  return `${Math.floor(elapsed / DAY)} 天前`
}

/** 等待时长文案：超 24 小时升级为「已超期」并给出催办语义 */
export function waitingText(value: unknown, now = Date.now()): string {
  const target = parseServerTime(value)
  if (!Number.isFinite(target)) return '等待时间未知'
  const elapsed = Math.max(0, now - target)
  if (elapsed >= DAY) {
    const days = Math.floor(elapsed / DAY)
    const hours = Math.floor((elapsed % DAY) / HOUR)
    return `已等待 ${days} 天 ${hours} 小时 · 可催办`
  }
  if (elapsed >= HOUR) return `已等待 ${Math.floor(elapsed / HOUR)} 小时`
  return `已等待 ${Math.max(1, Math.floor(elapsed / MINUTE))} 分钟`
}

/** 事件码 → 患者语言里程碑；与 lib/types.statusLabels 保持同一词表 */
export type Milestone = { code: string; label: string; at?: string; done: boolean }

export function patientMilestones(
  events: Array<{ code: string; at?: string }>,
  labels: Record<string, string>
): Milestone[] {
  return events.map(event => ({
    code: event.code,
    label: labels[event.code] ?? event.code,
    at: event.at,
    done: true
  }))
}

/** 操作者署名：审计记录统一格式，避免「系统」这种不可追溯的操作者 */
export function actorText(row: { operator_name?: unknown; operator_role?: unknown }): string {
  const name = typeof row.operator_name === 'string' && row.operator_name.trim()
    ? row.operator_name.trim()
    : '未知操作者'
  const role = typeof row.operator_role === 'string' && row.operator_role.trim()
    ? ` · ${row.operator_role.trim()}`
    : ''
  return `${name}${role}`
}

/** 病历打印样式开关：打印时隐藏导航与操作区，只输出正式病历 */
export const PRINT_STYLE_ID = 'carenexus-print-style'

export const printStyles = `
@media print {
  .app-shell__topbar, .app-shell__rail, .no-print { display: none !important; }
  .app-shell { display: block; }
  .page-stack { max-width: none; padding: 0; }
  .medical-record { border: 0; box-shadow: none; }
  body { background: #fff; color: #000; }
}
`
