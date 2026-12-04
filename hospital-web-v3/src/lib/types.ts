export type Row = Record<string, unknown>

export type Role = 'patient' | 'receptionist' | 'triage_nurse' | 'doctor' | 'clinical_lead' | 'ops_admin'

export type User = {
  username: string
  name: string
  role: Role
  capabilities: string[]
  isAdmin?: boolean
}

export const asRows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') as Row[] : []

export const asText = (value: unknown, fallback = '—') => value === undefined || value === null || value === '' ? fallback : String(value)

export const asNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const asObject = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}

export const humanStatus = (value: unknown) => ({
  PENDING: '待处理', NEED_MORE_INFO: '等待补充', CONFIRMED: '已确认', ESCALATED: '已升级急诊', REGISTERED: '已预约',
  DONE: '已完成', CANCEL: '已取消', CANCELLED: '已取消', UNPAID: '待支付', PAID: '已支付', EXPIRED: '已过期',
  AWAITING_PAYMENT: '待支付', DRAFT: '草稿', SUBMITTED: '已提交', ISSUED: '已开立', ORDERED: '待执行',
  SAMPLE_COLLECTED: '已采样', RESULT_READY: '结果已出', REFUNDED: '已退款', REJECTED: '已拒绝', SUPERSEDED: '已替代',
  DISPENSING: '配药中', DISPENSED: '已发药', CHECKED_IN: '已签到', WAITING_DOCTOR: '等待接诊',
  IN_CONSULTATION: '接诊中', ORDERS_PENDING: '待执行医嘱', WAITING_RESULTS: '等待结果', FOLLOW_UP: '待复诊',
  EMERGENCY_GUIDANCE: '急诊指引', TRIAGED: '已分流', SLOT_PROPOSED: '已匹配号源', WAITING_CONFIRMATION: '待确认',
  NEEDS_REVIEW: '待临床复核', EXTRACTED: '待确认', CONFIRMED_BY_PATIENT: '已确认', CLINICIAN_APPROVED: '已审核'
} as Record<string, string>)[String(value)] || asText(value)

export const dateText = (value: unknown) => asText(value).replace('T', ' ')
export const periodText = (value: unknown) => value === 'AM' ? '上午' : value === 'PM' ? '下午' : asText(value)

/** 状态只接受服务端计算结果，浏览器本地日期不能覆盖医院时区与过号规则。 */
export function registrationStatus(row: Row) {
  const status = String(row.status ?? '')
  if (['DONE', 'CANCEL', 'CANCELLED', 'EXPIRED'].includes(status)) return status === 'CANCELLED' ? 'CANCEL' : status
  return status
}
