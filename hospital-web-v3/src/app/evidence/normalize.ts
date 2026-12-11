import type { AgentRunDTO, EvidenceStep, EvidenceView, ViewScope } from './types'
import { canSee, sanitizeForPatient } from './roleScope'
import { deriveFailure } from './failure'

const TITLE: Record<string, string> = {
  symptom_tag_search: '症状标签检索',
  department_query: '科室查询',
  doctor_query: '医生查询',
  schedule_query: '号源核验',
  knowledge_search: '临床指南召回',
  knowledge_retrieve: '临床指南召回',
  red_flag_guard: '红旗安全校验',
  red_flag_check: '红旗安全校验'
}

const safeSummary = (step: AgentRunDTO['steps'][number]): string => {
  const title = TITLE[step.toolCode ?? ''] ?? '确定性核验'
  return step.failed
    ? `${title} 未通过，等待人工确认`
    : `${title} 已完成，耗时 ${step.costMs} ms`
}

export function normalizeRun(raw: AgentRunDTO, scope: ViewScope, now = Date.now(), facts: EvidenceView['facts'] = []): EvidenceView {
  const steps: EvidenceStep[] = raw.steps.map((step, i) => {
    const baseTitle = TITLE[step.toolCode ?? ''] ?? '确定性核验'
    const title = scope === 'PATIENT' ? sanitizeForPatient(baseTitle) : baseTitle
    const summary = scope === 'PATIENT'
      ? sanitizeForPatient(safeSummary(step))
      : safeSummary(step)
    return {
      id: `${raw.runId}-${i}`,
      index: step.stepIndex || i + 1,
      kind: step.toolCode ? 'TOOL' : 'VERIFY',
      title,
      summary,
      detail: canSee(scope, 'toolDetail') ? (step.outputJson ?? step.inputJson) : undefined,
      costMs: step.costMs,
      status: step.failed ? 'FAILED' : 'DONE',
      citation: canSee(scope, 'citation') && raw.citations?.length
        ? {
            // 患者端连证据标题与摘录也要剥离疾病名，避免绕过 summary 的白名单
            title: scope === 'PATIENT' ? sanitizeForPatient(raw.citations[0].title) : raw.citations[0].title,
            organization: raw.citations[0].organization ?? '',
            score: raw.citations[0].score ?? 0,
            excerpt: scope === 'PATIENT'
              ? sanitizeForPatient(raw.citations[0].excerpt ?? '')
              : raw.citations[0].excerpt ?? ''
          }
        : undefined
    }
  })

  const failure = deriveFailure(raw, now)
  return {
    runId: raw.runId,
    steps: scope === 'PATIENT'
      ? steps.filter(step => step.kind !== 'TOOL' || step.status === 'DONE')
      : steps,
    failure,
    facts,
    // 服务端四维优先；缺失时前端按工具步骤推导，但 slot 绝不伪造为 true。
    confidence: raw.confidence ?? {
      redFlag: raw.steps.some(step => (step.toolCode === 'red_flag_check' || step.toolCode === 'red_flag_guard') && !step.failed),
      tool: raw.steps.some(step => Boolean(step.toolCode) && !step.failed),
      knowledge: raw.steps.some(step => (step.toolCode === 'knowledge_retrieve' || step.toolCode === 'knowledge_search') && !step.failed),
      slot: Boolean(raw.canRegister)
    },
    canRegister: raw.canRegister === true && failure.kind === 'OK',
    redFlag: raw.redFlag,
    urgencyLevel: raw.urgencyLevel,
    departmentName: sanitizeForPatient(raw.departmentName ?? ''),
    nextAction: raw.nextAction ?? '',
    citations: canSee(scope, 'citation') && raw.citations
      ? raw.citations.map(c => ({
          ...c,
          title: scope === 'PATIENT' ? sanitizeForPatient(c.title) : c.title,
          excerpt: c.excerpt ? (scope === 'PATIENT' ? sanitizeForPatient(c.excerpt) : c.excerpt) : undefined
        }))
      : undefined,
    updatedAt: raw.updatedAt ?? ''
  }
}
