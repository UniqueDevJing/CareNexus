import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FlaskConical, Pill, ShieldAlert, Siren } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asArray, asNumber, asRawText, asText, dateText, humanStatus, type Row } from '../lib/types'
import { useRouteTab } from '../app/useRouteTab'
import { useAgentEvidence } from '../domain/evidence/useAgentEvidence'
import { Badge, Button, Drawer, EmptyState, Input, LoadingState, Panel, PanelHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/primitives'
import { EvidencePanel } from './EvidencePanel'

export function NurseWorkstation() {
  const qc = useQueryClient()
  const { tab, setTab } = useRouteTab('/triage', 'inbox')
  const [selectedItem, setSelectedItem] = useState<Row | null>(null)
  const [note, setNote] = useState('')
  const [examResultMap, setExamResultMap] = useState<Record<number, string>>({})
  const [dispositionMap, setDispositionMap] = useState<Record<number, string>>({})

  const inbox = useQuery({
    queryKey: ['triage-inbox'],
    queryFn: () => api.get<Row[]>('/triage/inbox')
  })

  const pharmacy = useQuery({
    queryKey: ['nurse-pharmacy'],
    queryFn: () => api.get<Row[]>('/nurse/pharmacy/queue')
  })

  const clinicalTasks = useQuery({
    queryKey: ['nurse-agent-tasks'],
    queryFn: () => api.get<Row[]>('/nurse/agent-tasks')
  })

  const exams = useQuery({
    queryKey: ['nurse-exams'],
    queryFn: () => api.get<Row[]>('/nurse/exam-orders/queue')
  })

  const runId = selectedItem ? asNumber(selectedItem.run_id) : 0
  const evidence = useAgentEvidence(runId > 0 ? String(runId) : null, 'triage_nurse')

  const resolveTriage = useMutation({
    mutationFn: ({ suggestionId, action }: { suggestionId: number; action: 'CONFIRM' | 'REQUEST_INFO' | 'ESCALATE' | 'REJECT' }) =>
      api.post('/triage/resolve', { suggestionId, action, note }),
    onSuccess: () => {
      setSelectedItem(null)
      setNote('')
      qc.invalidateQueries({ queryKey: ['triage-inbox'] })
      toast.success('已完成分诊复核处置')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '操作失败')
  })

  const dispense = useMutation({
    // 后端用 @RequestParam 收 prescriptionId，必须走 query
    mutationFn: (prescriptionId: number) => api.post('/nurse/pharmacy/dispense', undefined, { prescriptionId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['nurse-pharmacy'] })
      toast.success('已完成发药核对')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '发药失败')
  })

  const submitExamResult = useMutation({
    // 后端收的是 examId 与 result
    mutationFn: (orderId: number) => {
      // 检查结果必须由护士按实际报告填写，未记录不得默认成“未见明显异常”
      const result = (examResultMap[orderId] ?? '').trim()
      if (!result) throw new Error('请先填写检验/检查结果，未记录不能默认回传')
      return api.post('/nurse/exam-orders/result', { examId: orderId, result })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['nurse-exams'] })
      toast.success('检验/检查结果已回传至医生工作站')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '回传失败')
  })

  const claimTask = useMutation({
    mutationFn: (taskId: number) => api.post('/nurse/agent-tasks/claim', undefined, { taskId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['nurse-agent-tasks'] })
      toast.success('已接单，请尽快联系患者并完成处置')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '接单失败')
  })

  const completeTask = useMutation({
    mutationFn: (taskId: number) => {
      const dispositionNote = (dispositionMap[taskId] ?? '').trim()
      if (!dispositionNote) throw new Error('请先填写处置结论')
      return api.post('/nurse/agent-tasks/complete', undefined, { taskId, dispositionNote })
    },
    onSuccess: (_data, taskId) => {
      setDispositionMap(m => ({ ...m, [taskId]: '' }))
      qc.invalidateQueries({ queryKey: ['nurse-agent-tasks'] })
      toast.success('已完成处置并记录结论')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '完成处置失败')
  })

  const inboxRows = asArray(inbox.data)
  const clinicalRows = asArray(clinicalTasks.data)
  const crisisCount = clinicalRows.filter(t => asText(t.task_type) === 'EMERGENCY_ESCALATION').length

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="inbox">
            <ShieldAlert className="h-3.5 w-3.5" />
            高危与人工复核队列
            {inboxRows.length > 0 ? <Badge tone="critical">{inboxRows.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="clinical">
            <Siren className="h-3.5 w-3.5" />
            临床接管任务
            {crisisCount > 0 ? <Badge tone="critical">{crisisCount} 危机</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="pharmacy">
            <Pill className="h-3.5 w-3.5" />
            药房发药核对台
          </TabsTrigger>
          <TabsTrigger value="exams">
            <FlaskConical className="h-3.5 w-3.5" />
            检验检查结果回传
          </TabsTrigger>
        </TabsList>

        <TabsContent value="inbox" className="mt-3">
          <Panel>
            <PanelHeader title="预检分诊复核收件箱" />
            <div className="p-4">
              {inbox.isLoading ? (
                <LoadingState />
              ) : inboxRows.length === 0 ? (
                <EmptyState title="当前无待复核的分诊单" />
              ) : (
                <div className="space-y-2">
                  {inboxRows.map(item => {
                    const sid = asNumber(item.suggestion_id)
                    const isRed = asNumber(item.red_flag) === 1
                    // urgency_level 可能是空值（老数据未回填），此时按常规分诊呈现，
                    // 不能把占位符直接甩给护士看。
                    const urgency = asText(item.urgency_level, 'ROUTINE')
                    return (
                      <div key={sid} className="flex flex-wrap items-center justify-between gap-3 rounded border border-line bg-raised p-3 text-xs">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-ink">{asText(item.patient_name, '匿名患者')}</span>
                            <Badge tone={isRed ? 'critical' : 'signal'}>{isRed ? '红旗高危' : humanStatus(urgency)}</Badge>
                            <Badge tone="neutral">建议：{asText(item.department_name, '待定科室')}</Badge>
                          </div>
                          <div className="text-ink-secondary">{asText(item.reason ?? item.complaint, '未记录分诊理由')}</div>
                        </div>
                        <Button size="xs" variant="primary" onClick={() => setSelectedItem(item)}>
                          审阅证据并处置
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="clinical" className="mt-3">
          <Panel>
            <PanelHeader title="临床接管任务（危机任务置顶，须接单后处置）" />
            <div className="space-y-2 p-4">
              {clinicalTasks.isLoading ? (
                <LoadingState />
              ) : clinicalTasks.isError ? (
                <EmptyState title="临床任务加载失败" description={clinicalTasks.error instanceof Error ? clinicalTasks.error.message : '请稍后重试'} />
              ) : clinicalRows.length === 0 ? (
                <EmptyState title="暂无待接管的临床任务" />
              ) : (
                clinicalRows.map(task => {
                  const taskId = asNumber(task.task_id)
                  const isCrisis = asText(task.task_type) === 'EMERGENCY_ESCALATION'
                  const status = asText(task.status)
                  const note = dispositionMap[taskId] ?? ''
                  return (
                    <div key={taskId} className="space-y-2 rounded border border-line bg-raised p-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        {isCrisis ? (
                          <Badge tone="critical">
                            <Siren className="h-3 w-3" />
                            危机接管
                          </Badge>
                        ) : (
                          <Badge tone="signal">{humanStatus(asText(task.priority))}</Badge>
                        )}
                        <span className="font-semibold text-ink">{asText(task.title)}</span>
                        <Badge tone="neutral">{humanStatus(status)}</Badge>
                      </div>
                      <div className="text-ink-secondary">
                        患者：{asText(task.patient_name, '匿名患者')} · 创建：{dateText(task.create_time)}
                        {status === 'IN_PROGRESS'
                          ? ` · 接单人：${asText(task.assigned_name, `临床人员 #${asText(task.assigned_id)}`)}（${dateText(task.claim_time)}）`
                          : ''}
                      </div>
                      {asRawText(task.detail) ? <div className="text-ink-tertiary">{asText(task.detail)}</div> : null}
                      {status === 'OPEN' ? (
                        <Button size="xs" variant={isCrisis ? 'critical' : 'primary'} loading={claimTask.isPending} onClick={() => claimTask.mutate(taskId)}>
                          接单
                        </Button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            className="w-80"
                            value={note}
                            onChange={e => setDispositionMap(m => ({ ...m, [taskId]: e.target.value }))}
                            placeholder={isCrisis ? '处置结论必填：如已电话联系患者、家属陪同并转急诊' : '填写处置结论（必填）'}
                          />
                          <Button size="xs" variant="primary" disabled={!note.trim()} loading={completeTask.isPending} onClick={() => completeTask.mutate(taskId)}>
                            完成处置
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="pharmacy" className="mt-3">
          <Panel>
            <PanelHeader title="待发药处方队列" />
            <div className="space-y-2 p-4">
              {asArray(pharmacy.data).length === 0 ? (
                <EmptyState title="暂无待发药处方" />
              ) : (
                asArray(pharmacy.data).map(rx => (
                  <div key={asNumber(rx.prescription_id)} className="flex items-center justify-between rounded border border-line bg-raised p-3 text-xs">
                    <div>
                      <div className="font-semibold text-ink">处方 #{asText(rx.prescription_id)} · {asText(rx.patient_name)}</div>
                      <div className="text-ink-tertiary">{asText(rx.doctor_name)} · {humanStatus(asText(rx.status))}</div>
                    </div>
                    <Button size="xs" variant="primary" onClick={() => dispense.mutate(asNumber(rx.prescription_id))} loading={dispense.isPending}>
                      核对发药
                    </Button>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="exams" className="mt-3">
          <Panel>
            <PanelHeader title="待回传检验检查项目" />
            <div className="space-y-2 p-4">
              {asArray(exams.data).length === 0 ? (
                <EmptyState title="暂无待处理检查单" />
              ) : (
                asArray(exams.data).map(ex => {
                  const oid = asNumber(ex.exam_id)
                  return (
                    <div key={oid} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-raised p-3 text-xs">
                      <div>
                        <div className="font-semibold text-ink">{asText(ex.item_name)} · {asText(ex.patient_name)}</div>
                        <div className="text-ink-tertiary">{asText(ex.department_name)} · {humanStatus(asText(ex.status))}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          className="w-56"
                          value={examResultMap[oid] ?? ''}
                          onChange={e => setExamResultMap(m => ({ ...m, [oid]: e.target.value }))}
                          placeholder="按实际报告填写检验/检查结论（必填）"
                        />
                        <Button size="xs" variant="primary" disabled={!(examResultMap[oid] ?? '').trim()} loading={submitExamResult.isPending} onClick={() => submitExamResult.mutate(oid)}>
                          回传结果
                        </Button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </Panel>
        </TabsContent>
      </Tabs>

      <Drawer
        open={Boolean(selectedItem)}
        onOpenChange={open => !open && setSelectedItem(null)}
        title={`分诊复核 · ${asText(selectedItem?.patient_name)}`}
        subtitle="基于 Agent 推理轨迹与红旗边界进行人工裁决"
        wide
      >
        {selectedItem ? (
          <div className="space-y-4">
            <EvidencePanel view={evidence.data} scope="CLINICAL" citations={evidence.data?.citations} />
            <div className="space-y-2 rounded border border-line bg-raised p-3">
              <div className="text-xs font-semibold text-ink">护士复核意见与处置</div>
              <Input value={note} onChange={e => setNote(e.target.value)} placeholder="填写交接或补充问诊说明…" />
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="verified"
                  onClick={() => resolveTriage.mutate({ suggestionId: asNumber(selectedItem.suggestion_id), action: 'CONFIRM' })}
                >
                  确认分流放行
                </Button>
                <Button
                  variant="caution"
                  onClick={() => resolveTriage.mutate({ suggestionId: asNumber(selectedItem.suggestion_id), action: 'REQUEST_INFO' })}
                >
                  退回补充信息
                </Button>
                <Button
                  variant="critical"
                  onClick={() => resolveTriage.mutate({ suggestionId: asNumber(selectedItem.suggestion_id), action: 'ESCALATE' })}
                >
                  升级急诊处理 (ESCALATE)
                </Button>
                {asNumber(selectedItem.red_flag) !== 1 ? (
                  <Button
                    onClick={() => resolveTriage.mutate({ suggestionId: asNumber(selectedItem.suggestion_id), action: 'REJECT' })}
                  >
                    驳回建议
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
