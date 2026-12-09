import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, PlusCircle } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../../lib/api'
import { asNumber, asRows, asText, dateText, periodText, type Row } from '../../lib/types'
import { EmptyState, QueryState, StatusPill } from '../../components/Primitives'

export function DoctorScheduleTab({ enabled }: { enabled: boolean }) {
  const client = useQueryClient()

  const mySchedules = useQuery({
    queryKey: ['doctor', 'schedules'],
    enabled,
    queryFn: () => api.get<Row[]>('/doctor/schedules')
  })

  const addDoctorQuota = useMutation({
    mutationFn: (scheduleId: number) => api.post('/doctor/schedules/add-quota', undefined, { scheduleId, delta: 5 }),
    onSuccess: () => {
      toast.success('已增加 5 个弹性号源，系统将自动顺位唤醒候补患者')
      client.invalidateQueries({ queryKey: ['doctor', 'schedules'] })
    },
    onError: err => toast.error(err instanceof Error ? err.message : '加号失败')
  })

  const suspendDoctorSchedule = useMutation({
    mutationFn: (scheduleId: number) => api.post<Row>('/doctor/schedules/suspend', undefined, { scheduleId, reason: '医生临时急会诊/突发停诊' }),
    onSuccess: res => {
      const affected = asNumber(res?.affectedCount, 0)
      toast.success(affected > 0 ? `已停诊并向服务台派发 ${affected} 位患者的改约协调任务` : '该时段已设为停诊')
      client.invalidateQueries({ queryKey: ['doctor', 'schedules'] })
    },
    onError: err => toast.error(err instanceof Error ? err.message : '停诊操作失败')
  })

  return (
    <div className="flex flex-col gap-3">
      <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] text-xs text-[var(--muted)]">
        本人未来 7 日出诊排班与同科候补人数：应对高峰可点击「+5 临诊加号」（单时段上限 35 号）并自动唤醒候补队列；遇突发急会诊可点击「突发停诊」，系统将自动向服务台派发改约协调任务。
      </div>
      <QueryState query={mySchedules} onRetry={() => void mySchedules.refetch()}>
        <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
          {asRows(mySchedules.data).map(row => {
            const id = asNumber(row.id)
            const active = asNumber(row.status, 1) === 1
            const waitCount = asNumber(row.waitlist_count, 0)
            return (
              <div key={String(id)} className="p-3 rounded-xl border border-[var(--line)] bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-[var(--text)]">
                    {dateText(row.work_date)} · {periodText(row.period)} · {asText(row.department_name)}
                  </div>
                  <div className="text-[var(--subtle)] mt-0.5 tabular-nums">
                    余号 {asText(row.remain_num)} / {asText(row.total_num)} · 同科候补 {waitCount} 人
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill value={active ? '出诊开放' : '已停诊'} tone={active ? 'positive' : 'danger'} />
                  {active && (
                    <>
                      <button
                        type="button"
                        className="button button--quiet"
                        disabled={addDoctorQuota.isPending || asNumber(row.total_num) >= 35}
                        onClick={() => addDoctorQuota.mutate(id)}
                      >
                        <PlusCircle size={13} />+5 临诊加号
                      </button>
                      <button
                        type="button"
                        className="button button--danger"
                        disabled={suspendDoctorSchedule.isPending}
                        onClick={() => suspendDoctorSchedule.mutate(id)}
                      >
                        突发停诊
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
          {!asRows(mySchedules.data).length && (
            <EmptyState icon={<Calendar size={18} />} title="暂无排班" description="当前未查询到本人名下未来排班记录。" />
          )}
        </div>
      </QueryState>
    </div>
  )
}
