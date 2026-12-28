import { asArray, asNumber, asText, humanStatus, type Row } from '../../lib/types'
import { Button, EmptyState, ErrorState } from '../../components/ui/primitives'

export interface DoctorScheduleTabProps {
  schedulesData: unknown
  isError: boolean
  onRetry: () => void
  isAddingQuota: boolean
  onAddQuota: (scheduleId: number) => void
  isSuspending: boolean
  onRequestSuspend: (schedule: Row) => void
}

export function DoctorScheduleTab({
  schedulesData,
  isError,
  onRetry,
  isAddingQuota,
  onAddQuota,
  isSuspending,
  onRequestSuspend
}: DoctorScheduleTabProps) {
  const rows = asArray(schedulesData)
  if (isError) {
    return <ErrorState title="出诊排班加载失败" onRetry={onRetry} />
  }
  if (rows.length === 0) {
    return <EmptyState title="未来 7 日暂无个人排班" />
  }
  return (
    <>
      {rows.map(s => {
        const sid = asNumber(s.id)
        return (
          <div key={sid} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-raised p-3 text-xs">
            <div>
              <div className="font-semibold text-ink">
                {asText(s.work_date)} {asText(s.period)} · {asText(s.department_name)}
              </div>
              <div className="text-[11px] text-ink-tertiary tabular-nums">
                余号 {asText(s.remain_num)} / 总额度 {asText(s.total_num)} · 状态 {humanStatus(asText(s.status))}
              </div>
            </div>
            <div className="flex gap-1.5">
              <Button size="xs" loading={isAddingQuota} onClick={() => onAddQuota(sid)}>
                加号 +2
              </Button>
              <Button size="xs" variant="caution" loading={isSuspending} onClick={() => onRequestSuspend(s)}>
                停诊/恢复
              </Button>
            </div>
          </div>
        )
      })}
    </>
  )
}
