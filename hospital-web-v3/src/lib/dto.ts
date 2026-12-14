import type { Row } from './types'

/**
 * 核心接口 DTO 与运行时校验。
 *
 * 后端返回 snake_case 字段；这里只声明前端真正消费的字段并做轻量 guard：
 * 列表必须是数组、每行必须是对象、关键标识/状态字段类型必须正确。
 * 校验失败抛错，由 TanStack Query 的 isError 呈现错误态，
 * 而不是把字段改名/结构漂移静默渲染成空态或 0。
 * 未覆盖的长尾接口仍走 Row，清单见交付说明。
 */

export type DtoGuard<T> = (value: unknown) => value is T

const isRecord = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const idLike = (value: unknown) =>
  value === undefined || value === null || typeof value === 'number' || typeof value === 'string'

const textLike = (value: unknown) =>
  value === undefined || value === null || typeof value === 'string' || typeof value === 'number'

/** 通用行 guard 工厂：必填标识字段 + 状态字段类型校验，其余字段透传。 */
function rowGuard<T extends Row>(idFields: string[], textFields: string[] = []): DtoGuard<T> {
  return (value): value is T => {
    if (!isRecord(value)) return false
    return idFields.every(field => idLike(value[field])) &&
      textFields.every(field => textLike(value[field]))
  }
}

export interface RegistrationDto extends Row {
  id?: number | string
  registration_id?: number | string
  status?: string
  work_date?: string
  period?: string
  department_name?: string
  doctor_name?: string
  patient_name?: string
}

export interface BillDto extends Row {
  id?: number | string
  bill_id?: number | string
  status?: string
  amount?: number | string
  total_amount?: number | string
  item_name?: string
}

export interface TriageSuggestionDto extends Row {
  id?: number | string
  suggestion_id?: number | string
  status?: string
  urgency_level?: string
  suggested_department?: string
  confidence?: number | string
  manual_question?: string
}

export interface MedicalRecordDto extends Row {
  id?: number | string
  record_id?: number | string
  status?: string
  diagnosis?: string
  treatment_plan?: string
}

export interface AgentTaskDto extends Row {
  id?: number | string
  task_id?: number | string
  status?: string
  task_type?: string
  priority?: string
  title?: string
}

export interface PatientProfileDto extends Row {
  id?: number | string
  patient_id?: number | string
  name?: string
  real_name?: string
  gender?: string
  age?: number | string
}

export interface SlotDto extends Row {
  id?: number | string
  schedule_id?: number | string
  work_date?: string
  period?: string
  remaining?: number | string
  doctor_name?: string
}

export interface BalanceDto extends Row {
  balance?: number | string
  demoMode?: boolean
  demo_mode?: boolean
}

export const isRegistration = rowGuard<RegistrationDto>(['id', 'registration_id'], ['status', 'work_date', 'period'])
export const isBill = rowGuard<BillDto>(['id', 'bill_id'], ['status'])
export const isTriageSuggestion = rowGuard<TriageSuggestionDto>(['id', 'suggestion_id'], ['status', 'urgency_level'])
export const isMedicalRecord = rowGuard<MedicalRecordDto>(['id', 'record_id'], ['status'])
export const isAgentTask = rowGuard<AgentTaskDto>(['id', 'task_id'], ['status', 'task_type'])
export const isPatientProfile = rowGuard<PatientProfileDto>(['id', 'patient_id'], ['gender'])
export const isSlot = rowGuard<SlotDto>(['id', 'schedule_id'], ['work_date', 'period'])
export const isBalance: DtoGuard<BalanceDto> = (value): value is BalanceDto =>
  isRecord(value) && (value.balance === undefined || Number.isFinite(Number(value.balance)))

export class DtoError extends Error {
  constructor(name: string) {
    super(`接口数据格式异常（${name}），请重试或联系管理员`)
    this.name = 'DtoError'
  }
}

/** 校验列表响应：非数组或任一行不合 guard 即抛错进错误态，不静默丢行。 */
export function parseList<T extends Row>(value: unknown, guard: DtoGuard<T>, name: string): T[] {
  if (!Array.isArray(value)) throw new DtoError(name)
  for (const item of value) {
    if (!guard(item)) throw new DtoError(name)
  }
  return value as T[]
}

export interface PageResult<T extends Row> {
  rows: T[]
  total: number
  page: number
  size: number
}

/** 校验分页信封 {rows,total,page,size}；兼容旧数组响应（total=行数）。 */
export function parsePage<T extends Row>(value: unknown, guard: DtoGuard<T>, name: string): PageResult<T> {
  if (Array.isArray(value)) {
    const rows = parseList(value, guard, name)
    return { rows, total: rows.length, page: 1, size: rows.length }
  }
  if (!isRecord(value) || !Array.isArray(value.rows)) throw new DtoError(name)
  const rows = parseList(value.rows, guard, name)
  const total = Number(value.total)
  const page = Number(value.page)
  const size = Number(value.size)
  if (!Number.isFinite(total) || !Number.isFinite(page) || !Number.isFinite(size)) throw new DtoError(name)
  return { rows, total, page, size }
}

/** 校验单对象响应。 */
export function parseOne<T extends Row>(value: unknown, guard: DtoGuard<T>, name: string): T {
  if (!guard(value)) throw new DtoError(name)
  return value
}
