export const SYMPTOM_PRESETS = [
  { label: '咳嗽 / 喘息', text: '咳嗽伴轻微喘息三天，夜间加重。' },
  { label: '胸闷 / 心悸', text: '活动后胸闷心悸两天，偶有头晕，休息后稍缓解。' },
  { label: '腹痛 / 反酸', text: '上腹隐痛伴反酸两天，进食后加重。' },
  { label: '儿童发热', text: '孩子6岁，发热38.8℃一天伴咽痛咳嗽。' }
]

export const PHASES = [
  { key: 'INTAKE', label: '1. 症状采集' },
  { key: 'TRIAGED', label: '2. 风险分流' },
  { key: 'BOOKED', label: '3. 选号预约' },
  { key: 'CHECKED_IN', label: '4. 到院就诊' },
  { key: 'COMPLETED', label: '5. 结诊随访' }
]

/**
 * 结构化事实的键是英文（primary_symptom / duration …），
 * 直接甩给患者看等于把内部字段名暴露出去，这里翻成中文。
 */
export const FACT_LABELS: Record<string, string> = {
  primary_symptom: '主要症状',
  duration: '持续时间',
  severity: '严重程度',
  aggravating_factor: '加重因素',
  relieving_factor: '缓解因素',
  negative_symptom: '已否认的症状',
  red_flag_context: '危急征象',
  associated_symptom: '伴随症状',
  location: '部位',
  onset: '起病方式',
  onset_time: '起病时间',
  medication_history: '用药史',
  allergy_history: '过敏史'
}

export function phaseIndex(status: string): number {
  const s = status.toUpperCase()
  if (s === 'COMPLETED' || s === 'FOLLOW_UP') return 4
  if (s === 'CHECKED_IN' || s === 'WAITING_DOCTOR' || s === 'IN_CONSULTATION' || s === 'ORDERS_PENDING' || s === 'WAITING_RESULTS') return 3
  if (s === 'BOOKED') return 2
  if (s === 'TRIAGED' || s === 'SLOT_PROPOSED' || s === 'WAITING_CONFIRMATION' || s === 'EMERGENCY_GUIDANCE') return 1
  return 0
}
