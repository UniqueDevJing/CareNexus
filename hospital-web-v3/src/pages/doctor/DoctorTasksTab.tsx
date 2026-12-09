import type { UseQueryResult } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { asBoolean, asNumber, asRows, asText, type Row } from '../../lib/types'
import { EmptyState, QueryState, StatusPill } from '../../components/Primitives'

export function DoctorTasksTab({
  query,
  isPending,
  onResolve
}: {
  query: UseQueryResult<Row[]>
  isPending: boolean
  onResolve: (payload: { suggestionId: number; action: 'CONFIRM' | 'REJECT'; note: string }) => void
}) {
  const taskRows = asRows(query.data)
  return (
    <QueryState query={query} onRetry={() => void query.refetch()}>
      <div className="flex flex-col gap-3">
        {taskRows.length ? taskRows.map(task => (
          <div key={String(task.task_id)} className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
            <div className="flex items-center justify-between">
              <strong className="text-sm text-[var(--text)]">{asText(task.patient_name)} · {asText(task.title)}</strong>
              <StatusPill value={asBoolean(task.red_flag) ? '危急优先' : '待复核'} tone={asBoolean(task.red_flag) ? 'danger' : 'warning'} />
            </div>
            <p className="text-xs text-[var(--muted)] mt-1">{asText(task.reason || task.detail)}</p>
            {Boolean(task.suggestion_id) && (
              <div className="flex gap-2 mt-2.5">
                <button
                  type="button"
                  className="button button--primary"
                  disabled={isPending}
                  onClick={() => onResolve({ suggestionId: asNumber(task.suggestion_id), action: 'CONFIRM', note: '医生确认就诊方向' })}
                >
                  确认分诊
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={isPending}
                  onClick={() => onResolve({ suggestionId: asNumber(task.suggestion_id), action: 'REJECT', note: '建议线下人工进一步分流' })}
                >
                  转人工处理
                </button>
              </div>
            )}
          </div>
        )) : (
          <EmptyState icon={<Check size={18} />} title="暂无待接管任务" description="高风险或低置信度的分诊任务会推送到这里。" />
        )}
      </div>
    </QueryState>
  )
}
