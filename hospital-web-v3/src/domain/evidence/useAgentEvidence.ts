import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Role } from '../../lib/types'
import { scopeOf, normalizeRun } from '../../app/evidence'
import { adaptAgentRun, type EvidenceRunWire } from './adapter'

/**
 * 证据台数据唯一入口：查询 → 适配 → 按角色投影。
 * runId 为空时不发请求；接口缺失（404）时返回空证据，由 UI 显示空态，
 * 绝不回退成一份"看起来正常"的假数据。
 */
export function useAgentEvidence(runId: string | null | undefined, role: Role) {
  const scope = scopeOf(role)
  return useQuery({
    queryKey: ['agent-evidence', runId, scope],
    enabled: Boolean(runId),
    retry: (count, error) => {
      const status = (error as { status?: number })?.status
      return status !== 404 && count < 1
    },
    queryFn: async () => {
      // 按角色走各自受权路径；后端在 controller 内做归属校验。
      const base = role === 'doctor' ? '/doctor' : role === 'patient' ? '/patient' : '/ops'
      const wire = await api.get<EvidenceRunWire>(`${base}/runs/${runId}/evidence`)
      return adaptAgentRun(wire)
    },
    select: raw => normalizeRun(raw, scope),
    staleTime: 10_000
  })
}

/** 演示数据源：仅在 URL ?demo=1 时使用，并在 UI 上标注"演示数据"。 */
export function useDemoEvidence(role: Role) {
  const scope = scopeOf(role)
  return useQuery({
    queryKey: ['agent-evidence-demo', scope],
    queryFn: async () => {
      const { mockRun } = await import('../../app/evidence/mockEvidence')
      return mockRun
    },
    select: raw => normalizeRun(raw, scope),
    staleTime: Infinity
  })
}
