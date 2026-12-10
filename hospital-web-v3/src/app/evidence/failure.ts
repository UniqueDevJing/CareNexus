import type { AgentRunDTO, FailureState } from './types'

/** 判定顺序不可调换：DEGRADED 优先于一切，与后端 buildVerified 降级语义一致 */
export function deriveFailure(raw: AgentRunDTO, now = Date.now()): FailureState {
  if (raw.degraded) {
    return {
      kind: 'DEGRADED',
      reason: '模型服务异常，结果仅供人工复核，暂不支持自动预约'
    }
  }

  const timeout = raw.steps.find(step => step.failed && step.costMs >= 6000)
  if (timeout) {
    return { kind: 'TIMEOUT', toolCode: timeout.toolCode ?? '未知工具' }
  }

  if (raw.needsConfirmation) {
    const missing: string[] = []
    if (!raw.canRegister) missing.push('可约号源')
    if (!raw.steps.some(step => step.toolCode === 'knowledge_retrieve')) missing.push('循证依据')
    return { kind: 'NO_EVIDENCE', missing }
  }

  const parsed = Date.parse(raw.updatedAt.replace(' ', 'T') + (raw.updatedAt.includes('+') || raw.updatedAt.includes('Z') ? '' : '+08:00'))
  if (Number.isFinite(parsed) && now - parsed > 30_000) {
    return { kind: 'STALE', lastRunAt: raw.updatedAt }
  }

  return { kind: 'OK' }
}
