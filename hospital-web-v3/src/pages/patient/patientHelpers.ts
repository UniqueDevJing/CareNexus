import { asText } from '../../lib/types'

export type Message = { role: 'user' | 'assistant'; content: string; state?: 'streaming' | 'error' }

export const factLabels: Record<string, string> = {
  primary_symptom: '主要症状',
  onset_time: '开始时间',
  duration: '持续时长',
  severity: '症状程度',
  aggravating_factor: '诱因或加重因素',
  relieving_factor: '缓解因素',
  associated_symptom: '伴随症状',
  negative_symptom: '已排除症状',
  attachment_finding: '检查/用药资料',
  medical_history: '既往史',
  red_flag_context: '安全筛查'
}

export const quickReplies = [
  '昨晚开始咳嗽、有点喘',
  '持续 3 天了，一直反复',
  '没有发热、呼吸困难或胸痛',
  '想预约门诊看医生'
]

export const symptomStarters = [
  { title: '咳嗽 / 喘息', desc: '干咳、咳痰、呼吸不畅', text: '我最近出现咳嗽、有点喘，想了解需要挂哪个科' },
  { title: '胸闷 / 心慌', desc: '活动后胸闷、心跳加快', text: '我从昨晚开始胸闷心慌，活动后更明显' },
  { title: '腹痛 / 反酸', desc: '胃胀胃痛、恶心、拉肚子', text: '我最近肚子疼伴有反酸拉肚子，持续两天了' },
  { title: '头晕 / 头痛', desc: '偏头痛、眩晕、肢体麻木', text: '我这两天总是头晕头痛，没有发热' },
  { title: '皮肤起疹', desc: '皮疹、瘙痒、过敏红肿', text: '我身上起了很多红疹子而且很痒，持续两天了' },
  { title: '儿童不适', desc: '孩子发热、咳嗽、精神差', text: '孩子昨晚开始咳嗽、有点低烧，想咨询儿科' }
]

export const journeySteps = [
  { key: 'INTAKE', label: '1. 描述症状' },
  { key: 'TRIAGE', label: '2. 风险分流' },
  { key: 'BOOK', label: '3. 选号预约' },
  { key: 'VISIT', label: '4. 到院就诊' },
  { key: 'DONE', label: '5. 结诊随访' }
]

export function currentJourneyIndex(status: string | undefined, hasSuggestion: boolean, hasBooking: boolean) {
  if (!status || status === 'INTAKE') return hasSuggestion ? 1 : 0
  if (status === 'TRIAGED' || status === 'SLOT_PROPOSED' || status === 'WAITING_CONFIRMATION' || status === 'NEEDS_REVIEW') {
    return hasBooking ? 3 : 2
  }
  if (status === 'BOOKED' || status === 'CHECKED_IN' || status === 'WAITING_DOCTOR' || status === 'IN_CONSULTATION' || status === 'ORDERS_PENDING' || status === 'WAITING_RESULTS') {
    return 3
  }
  if (status === 'COMPLETED' || status === 'FOLLOW_UP') return 4
  return 1
}

export function factLabel(value: unknown) {
  const key = asText(value)
  return factLabels[key] || key.replaceAll('_', ' ')
}

export function factValue(factKey: unknown, value: unknown) {
  const key = asText(factKey)
  const text = asText(value, '未说明')
  if (key === 'duration' && ['持续', '持续中', '一直'].includes(text)) return '仍在发生（具体时长未说明）'
  return text
}

export function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function reviewerRoleLabel(value: unknown, pending: boolean) {
  const role = asText(value)
  if (role === 'triage_nurse' || role === 'nurse') return '分流护士'
  if (role === 'doctor') return '临床医生'
  if (role === 'clinical_lead') return '临床负责人'
  if (role === 'admin' || role === 'ops_admin') return '医疗运营人员'
  return pending ? '分流护士 / 临床复核人员' : '临床复核人员'
}

export function reviewStatusCopy(value: unknown) {
  const status = asText(value)
  if (status === 'PENDING') return '等待临床人员处理'
  if (status === 'NEED_MORE_INFO') return '等待你补充信息'
  if (status === 'CONFIRMED') return '临床已确认，可继续预约'
  if (status === 'ESCALATED') return '已转人工医生或急诊处理'
  if (status === 'REJECTED') return '已转人工服务'
  return '当前状态已同步'
}
