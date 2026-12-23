import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CheckSquare, PlusCircle, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asArray, asNumber, asText, humanStatus, type Row } from '../lib/types'
import { useRouteTab } from '../app/useRouteTab'
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Input, LoadingState, Panel, PanelHeader, Select, Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/primitives'
import { isRegistration, isSlot, parseList } from '../lib/dto'

export function FrontdeskWorkstation() {
  const qc = useQueryClient()
  const { tab, setTab } = useRouteTab('/frontdesk', 'requests')
  const [rescheduleTarget, setRescheduleTarget] = useState<Record<number, string>>({})
  const [newSched, setNewSched] = useState({ doctorId: '', workDate: '', shiftType: 'AM', totalQuota: '20' })
  // 退号/改期/加号先经确认弹窗，pending 期间弹窗锁定防重复提交
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'cancel'; row: Row }
    | { kind: 'reschedule'; row: Row; scheduleId: number }
    | { kind: 'quota'; row: Row }
    | null
  >(null)

  const requests = useQuery({
    queryKey: ['frontdesk-requests'],
    queryFn: async () => parseList(await api.get<unknown>('/frontdesk/requests'), isRegistration, '门诊挂号记录')
  })

  const schedules = useQuery({
    queryKey: ['frontdesk-schedules'],
    queryFn: async () => parseList(await api.get<unknown>('/frontdesk/schedule'), isSlot, '出诊排班')
  })

  const doctors = useQuery({
    queryKey: ['frontdesk-doctors'],
    enabled: tab === 'schedule',
    queryFn: () => api.get<Row[]>('/frontdesk/doctors')
  })

  const load = useQuery({
    queryKey: ['frontdesk-load'],
    enabled: tab === 'schedule',
    queryFn: () => api.get<Row[]>('/frontdesk/schedule/load')
  })

  const checkIn = useMutation({
    mutationFn: (registrationId: number) => api.post('/frontdesk/registration/check-in', undefined, { registrationId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['frontdesk-requests'] })
      toast.success('已完成到院签到')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '签到失败')
  })

  const cancelReg = useMutation({
    mutationFn: (registrationId: number) => api.post('/frontdesk/registration/cancel', undefined, { registrationId }),
    onSuccess: () => {
      setConfirmAction(null)
      qc.invalidateQueries({ queryKey: ['frontdesk-requests'] })
      toast.success('已办理退号')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '退号失败')
  })

  const reschedule = useMutation({
    mutationFn: ({ registrationId, scheduleId }: { registrationId: number; scheduleId: number }) =>
      // 后端用 @RequestParam 收这两个值，必须走 query 而不是 JSON body
      api.post('/frontdesk/registration/reschedule', undefined, { registrationId, targetScheduleId: scheduleId }),
    onSuccess: () => {
      setConfirmAction(null)
      qc.invalidateQueries({ queryKey: ['frontdesk-requests'] })
      qc.invalidateQueries({ queryKey: ['frontdesk-schedules'] })
      qc.invalidateQueries({ queryKey: ['frontdesk-load'] })
      toast.success('已完成改期调度')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '改期失败')
  })

  const addQuota = useMutation({
    mutationFn: (scheduleId: number) => api.post('/frontdesk/schedule/add-quota', undefined, { scheduleId, delta: 5 }),
    onSuccess: () => {
      setConfirmAction(null)
      qc.invalidateQueries({ queryKey: ['frontdesk-schedules'] })
      qc.invalidateQueries({ queryKey: ['frontdesk-load'] })
      toast.success('已弹性加号 +5')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '加号失败')
  })

  const createSchedule = useMutation({
    mutationFn: () =>
      api.post('/frontdesk/schedule/create', {
        doctorId: Number(newSched.doctorId),
        workDate: newSched.workDate,
        period: newSched.shiftType,
        totalNum: Number(newSched.totalQuota || 20)
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['frontdesk-schedules'] })
      qc.invalidateQueries({ queryKey: ['frontdesk-load'] })
      setNewSched(s => ({ ...s, workDate: '' }))
      toast.success('已新增医师排班')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '新增失败')
  })

  const schedRows = asArray(schedules.data)

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="requests">
            <CheckSquare className="h-3.5 w-3.5" />
            门诊签到、改期与退号
          </TabsTrigger>
          <TabsTrigger value="schedule">
            <CalendarDays className="h-3.5 w-3.5" />
            排班日历与弹性加号
          </TabsTrigger>
        </TabsList>
        {!['requests', 'schedule'].includes(tab) ? (
          <div className="mt-3">
            <EmptyState title="页面不存在" description="该服务台页面不存在，请从上方标签页选择要办理的业务。" />
          </div>
        ) : null}

        <TabsContent value="requests" className="mt-3">
          <Panel>
            <PanelHeader title="当日门诊挂号与签到台" />
            <div className="space-y-2 p-4">
              {schedules.isError ? (
                <ErrorState title="改期号源加载失败" description="排班号源未能加载，改期暂不可用；签到与退号不受影响。" onRetry={() => void schedules.refetch()} />
              ) : null}
              {requests.isLoading ? (
                <LoadingState />
              ) : requests.isError ? (
                <ErrorState title="门诊挂号记录加载失败" onRetry={() => void requests.refetch()} />
              ) : asArray(requests.data).length === 0 ? (
                <EmptyState title="暂无挂号记录" />
              ) : (
                asArray(requests.data).map(r => {
                  // 后端字段是 registration_id / period，没有 reg_no
                  const rid = asNumber(r.registration_id)
                  const st = asText(r.status)
                  return (
                    <div key={rid} className="flex flex-wrap items-center justify-between gap-3 rounded border border-line bg-raised p-3 text-xs">
                      <div>
                        <div className="font-semibold text-ink">
                          {asText(r.patient_name)} · {asText(r.department_name)} · {asText(r.doctor_name)}
                        </div>
                        <div className="text-[11px] text-ink-tertiary tabular-nums">
                          {asText(r.work_date)} {asText(r.period)} · 单号 #{asText(r.registration_id)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={st === 'CHECKED_IN' || st === 'DONE' ? 'verified' : 'signal'}>{humanStatus(st)}</Badge>
                        {(st === 'PAID' || st === 'BOOKED') ? (
                          <Button size="xs" variant="primary" loading={checkIn.isPending} disabled={checkIn.isPending} onClick={() => checkIn.mutate(rid)}>到院签到</Button>
                        ) : null}
                        {(st === 'PAID' || st === 'BOOKED' || st === 'AWAITING_PAYMENT') ? (
                          <>
                            <Select
                              aria-label={`改期目标号源（${asText(r.patient_name)}）`}
                              disabled={schedules.isError}
                              className="w-40"
                              value={rescheduleTarget[rid] ?? ''}
                              onChange={e => setRescheduleTarget(m => ({ ...m, [rid]: e.target.value }))}
                            >
                              <option value="">选择改期目标号源…</option>
                              {schedRows.filter(s => asNumber(s.remain_num) > 0).map(s => (
                                <option key={asNumber(s.schedule_id)} value={asNumber(s.schedule_id)}>
                                  {asText(s.doctor_name)} {asText(s.work_date)} {asText(s.period)}
                                </option>
                              ))}
                            </Select>
                            <Button
                              size="xs"
                              disabled={!rescheduleTarget[rid] || reschedule.isPending}
                              loading={reschedule.isPending}
                              onClick={() => setConfirmAction({ kind: 'reschedule', row: r, scheduleId: Number(rescheduleTarget[rid]) })}
                            >
                              <RefreshCw className="h-3 w-3" />
                              改期
                            </Button>
                            <Button size="xs" variant="critical" loading={cancelReg.isPending} disabled={cancelReg.isPending} onClick={() => setConfirmAction({ kind: 'cancel', row: r })}>退号</Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="schedule" className="mt-3 space-y-3">
          <Panel>
            <PanelHeader title="新增门诊排班" />
            {doctors.isError ? (
              <div className="p-4 pb-0">
                <ErrorState title="医师名单加载失败" description="医师名单未能加载，暂不能新增排班。" onRetry={() => void doctors.refetch()} />
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 lg:grid-cols-5">
              <Select aria-label="排班医师" disabled={doctors.isLoading || doctors.isError} value={newSched.doctorId} onChange={e => setNewSched(s => ({ ...s, doctorId: e.target.value }))}>
                <option value="">选择医师…</option>
                {asArray(doctors.data).map(d => (
                  <option key={asNumber(d.id)} value={asNumber(d.id)}>
                    {asText(d.name)}（{asText(d.department_name)}）
                  </option>
                ))}
              </Select>
              <Input aria-label="排班日期" type="date" value={newSched.workDate} onChange={e => setNewSched(s => ({ ...s, workDate: e.target.value }))} />
              <Select aria-label="排班时段" value={newSched.shiftType} onChange={e => setNewSched(s => ({ ...s, shiftType: e.target.value }))}>
                <option value="AM">上午 (AM)</option>
                <option value="PM">下午 (PM)</option>
              </Select>
              <Input aria-label="总号源数量" inputMode="numeric" value={newSched.totalQuota} onChange={e => setNewSched(s => ({ ...s, totalQuota: e.target.value }))} placeholder="总号源" />
              <Button variant="primary" loading={createSchedule.isPending} disabled={!newSched.doctorId || !newSched.workDate || createSchedule.isPending} onClick={() => createSchedule.mutate()}>
                <PlusCircle className="h-3.5 w-3.5" />
                创建排班
              </Button>
            </div>
          </Panel>

          <div className="grid gap-3 lg:grid-cols-3">
            <Panel className="lg:col-span-2">
              <PanelHeader title="全院出诊排班与余号控制" />
              <div className="space-y-2 p-4">
                {schedules.isLoading ? (
                  <LoadingState />
                ) : schedules.isError ? (
                  <ErrorState title="出诊排班加载失败" onRetry={() => void schedules.refetch()} />
                ) : schedRows.length === 0 ? (
                  <EmptyState title="暂无出诊排班" />
                ) : schedRows.map(s => {
                  const sid = asNumber(s.schedule_id)
                  return (
                    <div key={sid} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-raised p-2.5 text-xs">
                      <div>
                        <span className="font-semibold text-ink">{asText(s.department_name)} · {asText(s.doctor_name)}</span>
                        <span className="ml-2 text-ink-tertiary tabular-nums">
                          {asText(s.work_date)} {asText(s.period)} · 余 {asText(s.remain_num)}/{asText(s.total_num)}
                        </span>
                      </div>
                      <Button size="xs" variant="primary" loading={addQuota.isPending} disabled={addQuota.isPending} onClick={() => setConfirmAction({ kind: 'quota', row: s })}>
                        弹性加号 +5
                      </Button>
                    </div>
                  )
                })}
              </div>
            </Panel>

            <Panel>
              <PanelHeader title="科室号源饱和度" />
              <div className="space-y-2 p-4 text-xs">
                {load.isLoading ? (
                  <LoadingState />
                ) : load.isError ? (
                  <ErrorState title="科室号源饱和度加载失败" onRetry={() => void load.refetch()} />
                ) : asArray(load.data).length === 0 ? (
                  <EmptyState title="暂无号源饱和度数据" />
                ) : asArray(load.data).map((l, idx) => (
                  <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-raised px-3 py-2">
                    <span className="font-medium text-ink">{asText(l.department_name ?? l.name)}</span>
                    <Badge tone="signal" className="tabular-nums">余 {asText(l.remain_quota)} / {asText(l.total_quota)}</Badge>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={open => { if (!open) setConfirmAction(null) }}
        title={confirmAction?.kind === 'cancel' ? '确认退号？' : confirmAction?.kind === 'reschedule' ? '确认改期？' : '确认弹性加号？'}
        description={
          confirmAction?.kind === 'cancel'
            ? `${asText(confirmAction.row.patient_name)} · ${asText(confirmAction.row.department_name)} · ${asText(confirmAction.row.doctor_name)}（${asText(confirmAction.row.work_date)} ${asText(confirmAction.row.period)}，单号 #${asText(confirmAction.row.registration_id)}）。退号后号源释放，费用按退费流程处理。`
            : confirmAction?.kind === 'reschedule'
              ? `${asText(confirmAction.row.patient_name)} 的挂号（单号 #${asText(confirmAction.row.registration_id)}）将改到所选号源，原号源随即释放。`
              : confirmAction
                ? `${asText(confirmAction.row.department_name)} · ${asText(confirmAction.row.doctor_name)}（${asText(confirmAction.row.work_date)} ${asText(confirmAction.row.period)}）总号源增加 5，当前余 ${asText(confirmAction.row.remain_num)}/${asText(confirmAction.row.total_num)}。`
                : undefined
        }
        confirmLabel={confirmAction?.kind === 'cancel' ? '确认退号' : confirmAction?.kind === 'reschedule' ? '确认改期' : '确认加号 +5'}
        danger={confirmAction?.kind === 'cancel'}
        loading={cancelReg.isPending || reschedule.isPending || addQuota.isPending}
        onConfirm={() => {
          if (!confirmAction) return
          if (confirmAction.kind === 'cancel') cancelReg.mutate(asNumber(confirmAction.row.registration_id))
          else if (confirmAction.kind === 'reschedule') reschedule.mutate({ registrationId: asNumber(confirmAction.row.registration_id), scheduleId: confirmAction.scheduleId })
          else addQuota.mutate(asNumber(confirmAction.row.schedule_id))
        }}
      />
    </div>
  )
}
