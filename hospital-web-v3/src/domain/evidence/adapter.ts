import type { AgentRunDTO, ConfidenceBreakdown } from '../../app/evidence/types'

/** 后端原始结构。字段缺失就是缺失，绝不补默认值。 */
export interface EvidenceRunWire {
  runId: unknown
  status: unknown
  degraded?: unknown
  redFlag?: unknown
  urgencyLevel?: unknown
  needsConfirmation?: unknown
  canRegister?: unknown
  failureKind?: unknown
  confidence?: Partial<Record<keyof ConfidenceBreakdown, unknown>>
  departmentName?: unknown
  nextAction?: unknown
  updatedAt?: unknown
  createTime?: unknown
  steps?: unknown
  citations?: unknown
}

const tri = (v: unknown): boolean | undefined =>
  v === true || v === 1 || v === '1' || v === 'true' ? true
    : v === false || v === 0 || v === '0' || v === 'false' ? false
      : undefined

const text = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v : undefined

const FAILURE_KINDS = ['DEGRADED', 'NO_EVIDENCE', 'TIMEOUT', 'STALE'] as const

/**
 * wire → AgentRunDTO 的唯一入口。
 * 关键纪律：绝不用 createTime 冒充 updatedAt，否则 STALE 永远不触发。
 */
export function adaptAgentRun(w: EvidenceRunWire): AgentRunDTO {
  const c = w.confidence ?? {}
  const flags = [c.redFlag, c.tool, c.knowledge, c.slot].map(tri)
  const confidence: ConfidenceBreakdown | undefined = flags.every(v => v !== undefined)
    ? {
      redFlag: flags[0] as boolean,
      tool: flags[1] as boolean,
      knowledge: flags[2] as boolean,
      slot: flags[3] as boolean
    }
    : undefined

  const kind = String(w.failureKind ?? '')
  const failureKind = FAILURE_KINDS.find(k => k === kind) ?? null

  return {
    runId: text(w.runId) ?? 'UNKNOWN',
    status: w.status === 'FAILED' ? 'FAILED' : w.status === 'RUNNING' ? 'RUNNING' : 'SUCCESS',
    degraded: tri(w.degraded),
    redFlag: tri(w.redFlag),
    urgencyLevel: text(w.urgencyLevel),
    needsConfirmation: tri(w.needsConfirmation),
    canRegister: tri(w.canRegister),
    failureKind,
    confidence,
    departmentName: text(w.departmentName),
    nextAction: text(w.nextAction),
    updatedAt: text(w.updatedAt) ?? '',
    steps: Array.isArray(w.steps) ? w.steps.map((s: unknown, i: number) => {
      const row = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>
      return {
        stepIndex: Number(row.stepIndex ?? i + 1),
        toolCode: text(row.toolCode),
        inputJson: text(row.inputJson),
        outputJson: text(row.outputJson),
        costMs: Number(row.costMs ?? 0),
        failed: tri(row.failed) ?? false
      }
    }) : [],
    citations: Array.isArray(w.citations) ? w.citations
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .map(c => ({
        title: text(c.title) ?? '院内循证知识库',
        organization: text(c.organization),
        sectionRef: text(c.sectionRef),
        score: typeof c.score === 'number' ? c.score : undefined,
        excerpt: text(c.excerpt)
      })) : undefined
  }
}

export const __testing = { tri, text }
