import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Role } from '../../lib/types'
import { scopeOf, normalizeRun } from '../../app/evidence'
import { adaptAgentRun, type EvidenceRunWire } from './adapter'

/**
 * 每个角色只走自己有权限的证据入口。没有入口的角色（如服务台）不发起请求，
 * UI 直接显示「无证据」，而不是靠一次 403 来猜。
 */
const EVIDENCE_BASE: Partial<Record<Role, string>> = {
  doctor: '/doctor',
  patient: '/patient',
  ops_admin: '/ops',
  triage_nurse: '/triage'
}

/**
 * 证据台数据唯一入口：查询 → 适配 → 按角色投影。
 * runId 为空时不发请求；接口缺失（404）时返回空证据，由 UI 显示空态，
 * 绝不回退成一份"看起来正常"的假数据。
 */
export function useAgentEvidence(runId: string | null | undefined, role: Role) {
  const scope = scopeOf(role)
  const base = EVIDENCE_BASE[role]
  return useQuery({
    queryKey: ['agent-evidence', runId, scope, base],
    enabled: Boolean(runId) && Boolean(base),
    retry: (count, error) => {
      const status = (error as { status?: number })?.status
      return status !== 404 && status !== 403 && count < 1
    },
    queryFn: async () => {
      const wire = await api.get<EvidenceRunWire>(`${base}/runs/${runId}/evidence`)
      return adaptAgentRun(wire)
    },
    select: raw => normalizeRun(raw, scope),
    staleTime: 10_000
  })
}

/** 该角色能不能取证据——UI 用它决定要不要渲染证据区，而不是等请求失败。 */
export const canFetchEvidence = (role: Role) => Boolean(EVIDENCE_BASE[role])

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
