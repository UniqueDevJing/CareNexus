/**
 * 展示文案字典。
 * 原则：界面上不出现后端枚举原文；未登记的枚举必须有可读兜底，
 * 患者端尤其不允许把 internal code 直接摆到屏幕上。
 */

export const FACT_LABEL: Record<string, string> = {
  primary_symptom: '主要症状',
  duration: '持续时间',
  onset_time: '起病时间',
  severity: '严重程度',
  location: '部位',
  radiation: '放射',
  aggravating_factor: '加重因素',
  relieving_factor: '缓解因素',
  associated_symptom: '伴随症状',
  negative_symptom: '已否认',
  red_flag_context: '红旗判断依据',
  past_history: '既往史',
  allergy: '过敏',
  medication: '用药',
  fever: '发热',
  smoking: '吸烟史',
  consciousness: '意识',
  breathing: '呼吸',
  trauma: '外伤',
  pregnancy: '妊娠'
}

export const factLabel = (key: string | undefined) => (key ? FACT_LABEL[key] ?? '其他信息' : '其他信息')

export const URGENCY_LABEL: Record<string, string> = {
  ROUTINE: '常规',
  NON_URGENT: '非紧急',
  URGENT: '紧急',
  EMERGENCY: '危急',
  CRITICAL: '危急'
}

/** 缺字段 = 未评估；有值但没登记 = 未知。两者都不回退成后端枚举原文。 */
export const urgencyLabel = (value: string | undefined) =>
  value ? URGENCY_LABEL[value] ?? '未知' : '未评估'

/** Agent 运行状态：运营台也要说人话，DONE 不是给医生看的词。 */
export const RUN_STATUS_LABEL: Record<string, string> = {
  RUNNING: '运行中',
  DONE: '已完成',
  SUCCESS: '已完成',
  FAILED: '失败',
  TIMEOUT: '超时',
  DEGRADED: '降级完成'
}

export const runStatusLabel = (value: string | undefined) => (value ? RUN_STATUS_LABEL[value] ?? '状态未知' : '状态未知')

export const RELATION_LABEL: Record<string, string> = {
  SELF: '本人',
  SPOUSE: '配偶',
  CHILD: '子女',
  PARENT: '父母',
  OTHER: '其他'
}

export const relationLabel = (value: string | undefined) => (value ? RELATION_LABEL[value] ?? value : '')

/** 人工复核事件状态。 */
export const REVIEW_STATUS_LABEL: Record<string, string> = {
  PENDING: '待处理',
  NEED_MORE_INFO: '等患者补充',
  CONFIRMED: '已确认',
  RESOLVED: '已处理',
  REJECTED: '已转人工',
  SUPERSEDED: '已作废'
}

export const reviewStatusLabel = (value: string | undefined) =>
  value ? REVIEW_STATUS_LABEL[value] ?? '状态未知' : ''

/** 患者端时间线：正向、可理解、不暴露状态机。 */
export const EVENT_LABEL: Record<string, string> = {
  EPISODE_OPENED: '发起本次就医',
  EPISODE_CANCELLED: '本次就医已取消',
  SESSION_ATTACHED: '开始描述症状',
  TRIAGE_COMPLETED: '完成初步分流',
  SLOT_PROPOSED: '匹配到可选号源',
  SLOTS_MATCHED: '匹配到可选号源',
  SLOTS_UNAVAILABLE: '暂无可用号源',
  APPOINTMENT_BOOKED: '预约成功',
  APPOINTMENT_CANCELLED: '预约已取消',
  PAYMENT_SUCCESS: '完成缴费',
  CHECKED_IN: '到院签到',
  CHECK_IN: '到院签到',
  CONSULTATION_STARTED: '医生开始接诊',
  CONSULTATION_DONE: '医生完成接诊',
  VISIT_COMPLETED: '就诊完成',
  CASE_CLOSED: '本次就医已结案',
  FOLLOW_UP_SUBMITTED: '已提交随访反馈',
  CASE_FACT_CONFIRMED: '你确认了一项信息',
  CASE_FACT_REJECTED: '你纠正了一项信息',
  EMERGENCY_GUIDANCE: '已给出急诊指引',
  EMERGENCY_ESCALATION: '已转急诊处理',
  EMERGENCY_HANDOFF_COMPLETED: '急诊交接完成'
}

export const eventLabel = (code: string | undefined) => (code ? EVENT_LABEL[code] ?? '进度更新' : '进度更新')

/** 操作者角色：患者端只说「谁做的」，不说角色代码。 */
export const actorLabel = (role: string | undefined, patientFacing: boolean) => {
  const value = (role ?? '').toUpperCase()
  if (value === 'PATIENT') return patientFacing ? '你' : '患者'
  // 医生、护士、服务台在患者端说的是同一个词，不必按视角分叉；
  // 只有「系统」要分：患者不知道「系统」指谁，说「医院系统」才落地。
  if (value === 'DOCTOR') return '医生'
  if (value === 'NURSE' || value === 'TRIAGE_NURSE') return '护士'
  if (value === 'SYSTEM' || value === 'AGENT') return patientFacing ? '医院系统' : '系统'
  if (value === 'RECEPTIONIST') return '服务台'
  return patientFacing ? '医院系统' : '系统'
}
