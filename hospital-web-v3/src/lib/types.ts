export type Row = Record<string, unknown>

export type Role = 'patient' | 'receptionist' | 'triage_nurse' | 'doctor' | 'clinical_lead' | 'ops_admin' | 'unknown'

export type User = {
  username: string
  name: string
  role: Role
  capabilities: string[]
  isAdmin?: boolean
  mustChangePassword?: boolean
}

export const asRows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as Row[] : []
export const asArray = asRows

/** 空值一律返回兜底文案；纯空白也按空处理，避免把 "  " 渲染成一段空白。 */
export const asText = (value: unknown, fallback = '—') => {
  if (value === undefined || value === null) return fallback
  const text = String(value)
  return text.trim() === '' ? fallback : text
}

/** 只要原始文本，不要兜底符。用于「有没有过敏史」这类真假判断。 */
export const asRawText = (value: unknown) => {
  if (value === undefined || value === null) return ''
  return String(value).trim()
}


export const asNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const asObject = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}

export const asBoolean = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true'

/**
 * 覆盖后端会返回的全部业务枚举：挂号、账单、分诊建议、就医事件、病历、检查、处方与 Agent 任务。
 * 未登记的值原样透出，避免把未知状态静默翻译成一个看起来正常的词。
 */
const statusLabels: Record<string, string> = {
  // 挂号与账单
  AWAITING_PAYMENT: '待支付', UNPAID: '待支付', PAID: '已支付', REFUNDED: '已退费', REFUND_PENDING: '退款待处理',
  DONE: '已完成', CANCEL: '已取消', CANCELLED: '已取消', EXPIRED: '已过期',
  // 分诊建议
  PENDING: '待复核', NEED_MORE_INFO: '等待补充', CONFIRMED: '已确认', REGISTERED: '已预约',
  REJECTED: '已转人工', SUPERSEDED: '已作废',
  // 分诊紧急度（triage_suggestion.urgency_level）
  EMERGENCY: '急诊', URGENT_TODAY: '当日优先', ROUTINE: '常规分诊', URGENT: '紧急', HIGH: '高', MEDIUM: '中', LOW: '低',
  // 事实确认
  EXTRACTED: '待确认', CONFIRMED_BY_PATIENT: '患者已确认', CLINICIAN_APPROVED: '临床已审核',
  // 病历
  DRAFT: '草稿', SUBMITTED: '已提交',
  // 检查与处方
  ORDERED: '已开立', SAMPLE_COLLECTED: '已采样', RESULT_READY: '结果已出',
  ISSUED: '已开立', DISPENSING: '调配中', DISPENSED: '已发药',
  // 就医事件
  INTAKE: '收集症状', TRIAGED: '已分诊', SLOT_PROPOSED: '已匹配号源', WAITING_CONFIRMATION: '等待号源',
  BOOKED: '已预约', CHECKED_IN: '已签到', WAITING_DOCTOR: '候诊中', IN_CONSULTATION: '接诊中',
  ORDERS_PENDING: '医嘱待执行', WAITING_RESULTS: '等待结果', NEEDS_REVIEW: '待临床复核',
  COMPLETED: '已结诊', FOLLOW_UP: '待随访', EMERGENCY_GUIDANCE: '急诊指引',
  // 就医事件时间线里程碑（面向患者语言，避免暴露内部状态机事件码）
  EPISODE_OPENED: '发起本次就医',
  SESSION_ATTACHED: '开启智能预问诊',
  TRIAGE_GENERATED: '生成分流与科室建议',
  SUGGESTION_CONFIRMED: '确认推荐就诊科室',
  REGISTRATION_CREATED: '提交门诊挂号申请',
  PAYMENT_SUCCESS: '完成门诊费用结算',
  CONSULTATION_DONE: '医生完成接诊并下达建议',
  FOLLOW_UP_SUBMITTED: '提交诊后随访反馈',
  CASE_CLOSED: '本次就医已结案',
  // Agent 任务
  OPEN: '待处理', IN_PROGRESS: '处理中', WAITING_PATIENT: '等待患者'
}

export const humanStatus = (value: unknown) => statusLabels[String(value)] || asText(value)

export const dateText = (value: unknown) => asText(value).replace('T', ' ')
export const periodText = (value: unknown) => value === 'AM' ? '上午' : value === 'PM' ? '下午' : asText(value)

/** 状态只接受服务端计算结果，浏览器本地日期不能覆盖医院时区与过号规则。 */
export function registrationStatus(row: Row) {
  const status = String(row.status ?? '')
  if (['DONE', 'CANCEL', 'CANCELLED', 'EXPIRED'].includes(status)) return status === 'CANCELLED' ? 'CANCEL' : status
  return status
}

/** 服务端时间戳统一按医院时区解释；带偏移量的值按其自带偏移解析。 */
export function parseServerTime(value: unknown): number {
  const raw = value === undefined || value === null ? '' : String(value).trim()
  if (!raw) return Number.NaN
  // 锚点必须盖住两个分支：不分组时 `$` 只约束 `[+-]hh:mm` 那半边，
  // 「2026-12-11 10:00:00Z」会被当成无偏移量、被强行补上 +08:00，差 8 小时。
  const hasOffset = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(raw)
  const normalized = hasOffset ? raw.replace(' ', 'T') : `${raw.replace(' ', 'T')}+08:00`
  return Date.parse(normalized)
}

/** 剩余时间文案；已过期返回 null，由调用方决定是否展示作废提示。 */
export function remainingText(deadline: unknown, now: number) {
  const target = parseServerTime(deadline)
  if (Number.isNaN(target)) return null
  const seconds = Math.floor((target - now) / 1000)
  if (seconds <= 0) return null
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
