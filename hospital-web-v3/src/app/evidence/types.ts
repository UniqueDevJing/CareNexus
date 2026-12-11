import type { Role } from '../../lib/types'

/** 证据台视图角色：由业务 Role 映射而来，组件只认这三种可见性 */
export type ViewScope = 'PATIENT' | 'CLINICAL' | 'OPS'

export const scopeOf = (role: Role): ViewScope => {
  if (role === 'patient') return 'PATIENT'
  if (role === 'ops_admin') return 'OPS'
  return 'CLINICAL'
}

export type StepKind = 'RULE' | 'TOOL' | 'KNOWLEDGE' | 'VERIFY' | 'FINAL'
export type StepStatus = 'DONE' | 'WARN' | 'FAILED' | 'PENDING'

export interface EvidenceStep {
  id: string
  index: number
  kind: StepKind
  title: string
  /** 角色无关的安全摘要，禁止直接放模型 thought 原文 */
  summary: string
  /** 原始快照，仅 CLINICAL / OPS 可见 */
  detail?: string
  costMs: number
  status: StepStatus
  citation?: {
    title: string
    organization: string
    score: number
    excerpt: string
  }
}

export type FailureState =
  | { kind: 'OK' }
  | { kind: 'DEGRADED'; reason: string }
  | { kind: 'NO_EVIDENCE'; missing: string[] }
  | { kind: 'TIMEOUT'; toolCode: string }
  | { kind: 'STALE'; lastRunAt: string }

export type FactState = 'CONFIRMED' | 'PENDING' | 'REJECTED'

export interface EvidenceFact {
  id: number
  label: string
  detail: string
  state: FactState
}

export interface ConfidenceBreakdown {
  redFlag: boolean
  tool: boolean
  knowledge: boolean
  slot: boolean
}

export interface EvidenceView {
  runId: string
  steps: EvidenceStep[]
  failure: FailureState
  facts: EvidenceFact[]
  confidence: ConfidenceBreakdown
  canRegister: boolean
  redFlag?: boolean
  urgencyLevel?: string
  departmentName: string
  nextAction: string
  citations?: Array<{
    title: string
    organization?: string
    sectionRef?: string
    score?: number
    excerpt?: string
  }>
  /** 服务端给出的最后更新时间；为空字符串表示后端没有提供，UI 不得拿别的字段顶替 */
  updatedAt: string
}

/** 对齐后端 agent_step / agent_run / mcp_tool_call_log 字段 */
export interface AgentRunDTO {
  runId: string
  status: 'RUNNING' | 'SUCCESS' | 'FAILED'
  degraded?: boolean
  redFlag?: boolean
  urgencyLevel?: string
  needsConfirmation?: boolean
  canRegister?: boolean
  /** 服务端判定结果；存在时优先于前端启发式判定 */
  failureKind?: 'DEGRADED' | 'NO_EVIDENCE' | 'TIMEOUT' | 'STALE' | null
  /** 服务端给出的四维置信度；缺失表示"未核验"，绝不补 true */
  confidence?: ConfidenceBreakdown
  departmentName?: string
  nextAction?: string
  updatedAt: string
  steps: Array<{
    stepIndex: number
    toolCode?: string
    inputJson?: string
    outputJson?: string
    costMs: number
    failed?: boolean
  }>
  citations?: Array<{
    title: string
    organization?: string
    sectionRef?: string
    score?: number
    excerpt?: string
  }>
}
