import { useQuery } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { asRows, asNumber, asText, type Row } from '../../../lib/types'

export function useDoctorRegistrations() {
  return useQuery({
    queryKey: ['doctor', 'registrations', 'v3'],
    queryFn: () => api.get<Row[]>('/doctor/registrations'),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false
  })
}

export function useDoctorTasks() {
  return useQuery({
    queryKey: ['doctor', 'agent-tasks', 'v3'],
    queryFn: () => api.get<Row[]>('/doctor/agent-tasks')
  })
}

/** 从挂号行里取关联 runId；后端未提供则为空，UI 显示"暂无证据"，不伪造。 */
export function runIdOf(row: Row | null): string | null {
  if (!row) return null
  const raw = row.agent_run_id ?? row.run_id ?? row.agentRunId
  if (raw === undefined || raw === null || raw === '') return null
  return String(raw)
}

export function rowLabel(row: Row): string {
  return `${asText(row.patient_name, '未命名患者')} · #${asNumber(row.registration_id)}`
}
