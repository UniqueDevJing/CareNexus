import { useQuery } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { asRows, type Row } from '../../../lib/types'

export function useAgentRuns() {
  return useQuery({
    queryKey: ['ops', 'runs', 'v3'],
    queryFn: () => api.get<unknown>('/ops/runs')
  })
}

export function extractRuns(data: unknown): Row[] {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return asRows(obj.runs)
}

export function extractToolLogs(data: unknown): Row[] {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return asRows(obj.toolLogs)
}

export function runIdOf(row: Row): string | null {
  const raw = row.run_id ?? row.id
  return raw === undefined || raw === null || raw === '' ? null : String(raw)
}
