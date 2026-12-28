import { asArray, asNumber, asText, type Row } from '../../lib/types'
import { Badge, Button, ErrorState, LoadingState, Panel, PanelHeader } from '../../components/ui/primitives'

export interface DoctorAgentTasksPanelProps {
  tasksData: unknown
  isLoading: boolean
  isError: boolean
  error: unknown
  onRetry: () => void
  isResolving: boolean
  onResolve: (task: Row) => void
}

export function DoctorAgentTasksPanel({
  tasksData,
  isLoading,
  isError,
  error,
  onRetry,
  isResolving,
  onResolve
}: DoctorAgentTasksPanelProps) {
  const tasks = asArray(tasksData)
  return (
    <Panel>
      <PanelHeader title="AI 接管待办任务" action={<Badge tone="ai">{isError ? '加载失败' : tasks.length}</Badge>} />
      <div className="space-y-2 p-3">
        {isLoading ? (
          <LoadingState />
        ) : isError ? (
          <ErrorState title="接管任务加载失败" description={error instanceof Error ? error.message : undefined} onRetry={onRetry} />
        ) : tasks.length === 0 ? (
          <div className="text-center text-[11px] text-ink-tertiary py-3">暂无待处理协同任务</div>
        ) : (
          tasks.map(t => (
            <div key={asNumber(t.task_id)} className="rounded border border-line bg-raised p-2.5 text-xs space-y-1.5">
              <div className="font-medium text-ink">{asText(t.title ?? t.task_type, '未命名协同任务')}</div>
              <div className="text-[11px] text-ink-tertiary">{asText(t.description ?? t.detail ?? t.payload_json, '任务详情未填写')}</div>
              <Button size="xs" variant="primary" disabled={!asNumber(t.suggestion_id)} loading={isResolving} onClick={() => onResolve(t)}>
                {asNumber(t.red_flag) === 1 ? '升级急诊处置' : '确认接管'}
              </Button>
            </div>
          ))
        )}
      </div>
    </Panel>
  )
}
