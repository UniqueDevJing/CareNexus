const PERIOD_END_HOUR = {
  AM: 12,
  PM: 18
}

function dateParts(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')]
}

function appointmentDate(value) {
  const text = String(value || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : ''
}

/**
 * 预约记录不是数据库里的实时状态。未结诊的预约在门诊时段结束后必须显示为过期，
 * 但不回写 status，避免覆盖真实的接诊审计状态。
 */
export function isAppointmentExpired(row, now = new Date()) {
  const status = String(row?.display_status || row?.status || '').toUpperCase()
  if (['DONE', 'CANCEL', 'CANCELLED', 'EXPIRED'].includes(status)) return status === 'EXPIRED'

  const date = appointmentDate(row?.work_date)
  if (!date) return false
  const today = dateParts(now).join('-')
  if (date < today) return true
  if (date > today) return false

  const endHour = PERIOD_END_HOUR[String(row?.period || '').toUpperCase()]
  return Number.isFinite(endHour) && now.getHours() >= endHour
}

export function appointmentState(row, now = new Date()) {
  const status = String(row?.display_status || row?.status || '').toUpperCase()
  if (status === 'DONE') return { code: 'DONE', label: '已完成', tone: 'done' }
  if (status === 'CANCEL' || status === 'CANCELLED') return { code: 'CANCELLED', label: '已取消', tone: 'cancelled' }
  if (status === 'EXPIRED' || isAppointmentExpired(row, now)) return { code: 'EXPIRED', label: '已过期', tone: 'expired' }
  return { code: 'PENDING', label: '待就诊', tone: 'waiting' }
}

