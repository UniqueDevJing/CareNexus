import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Calendar, CheckCircle2, ClipboardList, FileCheck2, FlaskConical, Pill, Search, Sparkles, Stethoscope } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { isAgentTask, isMedicalRecord, isRegistration, isSlot, parseList, parseOne } from '../lib/dto'
import { asArray, asNumber, asRawText, asText, humanStatus, type Row } from '../lib/types'
import { useRouteTab } from '../app/useRouteTab'
import { useAgentEvidence } from '../domain/evidence/useAgentEvidence'
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Panel,
  PanelHeader,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea
} from '../components/ui/primitives'
import { EvidencePanel } from './EvidencePanel'
import { cn } from '../lib/cn'

/**
 * 病历表单字段只取原始文本：展示兜底符“—”不得进入表单并落库，
 * 历史已落库的“—”按未记录处理，下次保存时清掉。
 */
const clinicalText = (value: unknown) => {
  const text = asRawText(value)
  return text === '—' ? '' : text
}

export function DoctorWorkstation() {
  const qc = useQueryClient()
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'PAID' | 'DONE'>('ALL')
  const [search, setSearch] = useState('')
  const [selectedRegId, setSelectedRegId] = useState<number | null>(null)
  // 中栏标签与顶栏导航同源：URL 即状态，刷新与直达链接都落到同一个视图
  const { tab: centerTab, setTab: setCenterTab } = useRouteTab('/doctor', 'emr')
  const [recordId, setRecordId] = useState<number | null>(null)

  // 病历七段：字段名与后端 medical_record 表严格一致，避免"存了但读不出来"
  const [emr, setEmr] = useState({
    chief_complaint: '',
    present_illness: '',
    past_history: '',
    allergy_history: '',
    assistant_exam: '',
    diagnosis: '',
    treatment: ''
  })
  const [amendText, setAmendText] = useState('')
  const [examForm, setExamForm] = useState({ itemCode: '', clinicalNote: '' })
  const [drugQuery, setDrugQuery] = useState('')
  const [debouncedDrugQuery, setDebouncedDrugQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedDrugQuery(drugQuery.trim()), 300)
    return () => clearTimeout(timer)
  }, [drugQuery])
  const [selectedDrug, setSelectedDrug] = useState<Row | null>(null)
  const [rxForm, setRxForm] = useState({ qty: '', dosage: '', frequency: '', days: '' })
  // 高风险动作二次确认：签署归档 / 结诊 / 停诊，确认后才 mutate
  const [submitOpen, setSubmitOpen] = useState(false)
  const [finishOpen, setFinishOpen] = useState(false)
  const [pendingSuspend, setPendingSuspend] = useState<Row | null>(null)

  const regs = useQuery({
    queryKey: ['doctor-regs'],
    queryFn: async () => parseList(await api.get<unknown>('/doctor/registrations'), isRegistration, '接诊队列')
  })

  const agentTasks = useQuery({
    queryKey: ['doctor-agent-tasks'],
    queryFn: async () => parseList(await api.get<unknown>('/doctor/agent-tasks'), isAgentTask, 'AI 接管任务')
  })

  const schedules = useQuery({
    queryKey: ['doctor-schedules'],
    enabled: centerTab === 'schedule',
    queryFn: async () => parseList(await api.get<unknown>('/doctor/schedules'), isSlot, '出诊排班')
  })

  const regList = asArray(regs.data).filter(r => {
    const st = asText(r.status)
    if (filterStatus !== 'ALL' && st !== filterStatus && !(filterStatus === 'PAID' && st === 'CHECKED_IN')) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return asText(r.patient_name).toLowerCase().includes(q) || asText(r.chief_complaint).toLowerCase().includes(q)
    }
    return true
  })

  useEffect(() => {
    if (regList.length && (selectedRegId === null || !regList.some(r => asNumber(r.registration_id) === selectedRegId))) {
      setSelectedRegId(asNumber(regList[0].registration_id))
    }
  }, [regList, selectedRegId])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || regList.length < 2) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
      const key = e.key.toLowerCase()
      if (key !== 'j' && key !== 'k') return
      const idx = regList.findIndex(r => asNumber(r.registration_id) === selectedRegId)
      const next = key === 'j' ? (idx + 1) % regList.length : (idx - 1 + regList.length) % regList.length
      setSelectedRegId(asNumber(regList[next].registration_id))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [regList, selectedRegId])

  const activeReg = regList.find(r => asNumber(r.registration_id) === selectedRegId) ?? null
  // 后端叫 agent_run_id，不叫 run_id
  const activeRunId = activeReg ? asNumber(activeReg.agent_run_id) : 0
  const isDone = asText(activeReg?.status) === 'DONE'
  const patientId = asNumber(activeReg?.patient_id)

  const recordDetail = useQuery({
    queryKey: ['doctor-record', selectedRegId],
    enabled: Boolean(selectedRegId) && centerTab === 'emr',
    queryFn: async () => parseOne(await api.get<unknown>('/doctor/record', { registrationId: selectedRegId }), isMedicalRecord, '病历详情')
  })

  const examOrders = useQuery({
    queryKey: ['doctor-exams', selectedRegId],
    enabled: Boolean(selectedRegId) && centerTab === 'orders',
    queryFn: () => api.get<Row[]>('/doctor/exam-orders', { registrationId: selectedRegId })
  })

  const rxList = useQuery({
    queryKey: ['doctor-rx', selectedRegId],
    enabled: Boolean(selectedRegId) && centerTab === 'orders',
    queryFn: () => api.get<Row[]>('/doctor/prescriptions', { registrationId: selectedRegId })
  })

  const examCatalog = useQuery({
    queryKey: ['doctor-exam-catalog'],
    queryFn: () => api.get<Row[]>('/doctor/exam-catalog')
  })

  const drugs = useQuery({
    queryKey: ['doctor-drugs', debouncedDrugQuery],
    enabled: centerTab === 'orders',
    // 防抖等待与请求期间保留上一批结果，避免列表闪烁成空
    placeholderData: prev => prev,
    queryFn: () => api.get<Row[]>('/doctor/drugs', { q: debouncedDrugQuery })
  })

  const evidence = useAgentEvidence(activeRunId > 0 ? String(activeRunId) : null, 'doctor')

  useEffect(() => {
    const rec = recordDetail.data
    // 后端在还没有病历时返回空对象，用 id 判断"确实拿到了病历"
    if (!rec?.id) {
      if (activeReg) {
        setEmr({
          chief_complaint: clinicalText(activeReg.chief_complaint),
          present_illness: clinicalText(activeReg.present_illness_draft),
          past_history: clinicalText(activeReg.past_history),
          allergy_history: clinicalText(activeReg.allergic_history),
          assistant_exam: '',
          diagnosis: '',
          treatment: ''
        })
      }
      setRecordId(null)
      return
    }
    setRecordId(asNumber(rec.id))
    setEmr({
      chief_complaint: clinicalText(rec.chief_complaint ?? activeReg?.chief_complaint),
      present_illness: clinicalText(rec.present_illness ?? activeReg?.present_illness_draft),
      past_history: clinicalText(rec.past_history ?? activeReg?.past_history),
      allergy_history: clinicalText(rec.allergy_history ?? activeReg?.allergic_history),
      assistant_exam: clinicalText(rec.assistant_exam),
      diagnosis: clinicalText(rec.diagnosis),
      treatment: clinicalText(rec.treatment)
    })
  }, [recordDetail.data, activeReg])

  const recordPayload = () => ({
    registration_id: selectedRegId,
    patient_id: patientId,
    ...(recordId ? { id: recordId } : {}),
    // 空字段提交空值；占位符“—”只是展示兜底，绝不作为病历内容落库
    chief_complaint: clinicalText(emr.chief_complaint),
    present_illness: clinicalText(emr.present_illness),
    past_history: clinicalText(emr.past_history),
    allergy_history: clinicalText(emr.allergy_history),
    assistant_exam: clinicalText(emr.assistant_exam),
    diagnosis: clinicalText(emr.diagnosis),
    treatment: clinicalText(emr.treatment)
  })

  const saveRecord = useMutation({
    mutationFn: () => api.post<{ recordId: number }>('/doctor/record/save', recordPayload()),
    onSuccess: data => {
      setRecordId(asNumber(data?.recordId))
      qc.invalidateQueries({ queryKey: ['doctor-record', selectedRegId] })
      toast.success('病历草稿已保存')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '保存失败')
  })

  const submitRecord = useMutation({
    mutationFn: async () => {
      if (!clinicalText(emr.diagnosis) || !clinicalText(emr.treatment)) {
        throw new Error('签署归档前必须填写临床初步诊断与处理意见')
      }
      // 归档需要病历号；医生可能直接点「签署归档」而没先存草稿，所以这里先兜底存一次
      let rid = recordId
      if (!rid) {
        const saved = await api.post<{ recordId: number }>('/doctor/record/save', recordPayload())
        rid = asNumber(saved?.recordId)
        setRecordId(rid)
      }
      // 后端用 @RequestParam 收 recordId 与 registrationId
      return api.post('/doctor/record/submit', undefined, { recordId: rid, registrationId: selectedRegId })
    },
    onSuccess: () => {
      setSubmitOpen(false)
      qc.invalidateQueries({ queryKey: ['doctor-record', selectedRegId] })
      qc.invalidateQueries({ queryKey: ['doctor-regs'] })
      toast.success('病历已正式签署归档')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '提交失败')
  })

  const finishVisit = useMutation({
    mutationFn: () => {
      // required 真校验：诊断为空不得结诊（按钮禁用之外再拦一层）
      if (!clinicalText(emr.diagnosis)) throw new Error('结诊前必须填写临床初步诊断')
      return api.post('/doctor/registration/done', undefined, { registrationId: selectedRegId })
    },
    onSuccess: () => {
      setFinishOpen(false)
      qc.invalidateQueries({ queryKey: ['doctor-regs'] })
      toast.success('已完成本次接诊')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '结诊失败')
  })

  const amendRecord = useMutation({
    mutationFn: () =>
      api.post('/doctor/record/amend', {
        recordId,
        reason: '门诊补充说明',
        content: amendText
      }),
    onSuccess: () => {
      setAmendText('')
      qc.invalidateQueries({ queryKey: ['doctor-record', selectedRegId] })
      toast.success('已追加病历修订附注')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '修订失败')
  })

  const orderExam = useMutation({
    mutationFn: () => {
      // 费用由服务端检查目录统一计价，页面只提交目录编码
      if (!examForm.itemCode) throw new Error('请选择检查目录项目')
      const item = asArray(examCatalog.data).find(row => asText(row.code) === examForm.itemCode)
      if (!item) throw new Error('检查目录中不存在或已停用该项目')
      return api.post('/doctor/exam-orders', {
        registrationId: selectedRegId,
        patientId,
        itemCode: examForm.itemCode,
        itemName: asText(item.name)
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['doctor-exams', selectedRegId] })
      toast.success('检查/检验申请单已开立')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '开立失败')
  })

  const issueRx = useMutation({
    mutationFn: () => {
      if (!selectedDrug) throw new Error('请先选择药品')
      // 用法用量不得预填冒充医嘱：单次用量/频次/数量/天数均由医生显式填写
      if (!rxForm.dosage.trim() || !rxForm.frequency.trim()) throw new Error('请填写单次用量与频次')
      if (!(Number(rxForm.qty) > 0) || !(Number(rxForm.days) > 0)) throw new Error('药品数量与用药天数必须大于 0')
      return api.post('/doctor/prescriptions', {
        registrationId: selectedRegId,
        patientId,
        items: [
          {
            drugCode: asText(selectedDrug.code),
            drugName: asText(selectedDrug.name),
            quantity: Number(rxForm.qty),
            dosage: rxForm.dosage,
            frequency: rxForm.frequency,
            days: Number(rxForm.days)
          }
        ]
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['doctor-rx', selectedRegId] })
      toast.success('电子处方已开立并完成过敏校验')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '开方失败')
  })

  const resolveTask = useMutation({
    // 后端 ManualReviewService.resolve 收 suggestionId + action；红旗只能升级急诊处置
    mutationFn: (task: Row) =>
      api.post('/doctor/agent-tasks/resolve', {
        suggestionId: asNumber(task.suggestion_id),
        action: asNumber(task.red_flag) === 1 ? 'ESCALATE' : 'CONFIRM'
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['doctor-agent-tasks'] })
      toast.success('已处理 AI 协同接管任务')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '接管处理失败')
  })

  const addQuota = useMutation({
    mutationFn: (scheduleId: number) => api.post('/doctor/schedules/add-quota', undefined, { scheduleId, delta: 2 }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['doctor-schedules'] })
      toast.success('已增加 2 个门诊号源')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '加号失败')
  })

  const suspendSchedule = useMutation({
    mutationFn: (scheduleId: number) => api.post('/doctor/schedules/suspend', undefined, { scheduleId, reason: '医生手动调整出诊状态' }),
    onSuccess: () => {
      setPendingSuspend(null)
      qc.invalidateQueries({ queryKey: ['doctor-schedules'] })
      toast.success('已更新排班状态')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '排班状态更新失败')
  })

  const chartData = (evidence.data?.steps ?? []).map(s => ({
    name: s.title.slice(0, 6),
    ms: s.costMs
  }))

  return (
    <div className="space-y-3">
      {/* 顶部常驻患者上下文条（Epic Storyboard 风格） */}
      {activeReg ? (
        <Panel className="px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-ink">{asText(activeReg.patient_name, '未登记姓名')}</span>
                <Badge tone="neutral">
                  {asText(activeReg.gender, '性别未登记')} · {asText(activeReg.age, '年龄未登记')}岁
                </Badge>
                <Badge tone="signal">{asText(activeReg.department_name ?? activeReg.department, '未分科')}</Badge>
                <Badge tone={isDone ? 'verified' : 'caution'}>{humanStatus(asText(activeReg.status))}</Badge>
                {asText(activeReg.status) === 'PAID' ? <Badge tone="caution">待患者到院签到后方可归档病历</Badge> : null}
              </div>
              {clinicalText(activeReg.allergic_history) ? (
                <Badge tone="critical">
                  <AlertTriangle className="h-3 w-3" />
                  过敏：{clinicalText(activeReg.allergic_history)}
                </Badge>
              ) : (
                // 后端 allergic_history 为自由文本，无“已确认无过敏”字段；
                // 空值只代表未记录，不能渲染成已核验的无过敏
                <Badge tone="caution">过敏史未记录</Badge>
              )}
              {asNumber(activeReg.red_flag) === 1 ? <Badge tone="critical">急诊红旗患者</Badge> : null}
            </div>
            <div className="text-[11px] text-ink-tertiary tabular-nums">挂号单 #{asText(activeReg.registration_id)}</div>
          </div>
          {asRawText(activeReg.present_illness_draft) ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-agent-line bg-agent-wash/40 px-3 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <span className="mr-2 font-semibold text-agent">AI 预问诊摘要：</span>
                <span className="text-ink-secondary">{asText(activeReg.present_illness_draft)}</span>
              </div>
              {!isDone ? (
                <Button
                  size="xs"
                  variant="ai"
                  onClick={() => {
                    setEmr(prev => ({ ...prev, present_illness: clinicalText(activeReg.present_illness_draft) }))
                    toast.success('已一键填入现病史')
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  采纳填入病历
                </Button>
              ) : null}
            </div>
          ) : null}
        </Panel>
      ) : null}

      {/* 三栏式医生工作站主网格 */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* 左栏：候诊队列 + AI 接管待办 */}
        <aside aria-label="候诊队列" className="space-y-3 lg:col-span-3">
          <Panel>
            <PanelHeader
              title={
                <span className="flex items-center gap-1.5">
                  <Stethoscope className="h-3.5 w-3.5 text-signal" />
                  {regs.isError ? '今日接诊队列（加载失败）' : `今日接诊队列（${regList.length}）`}
                </span>
              }
              action={
                regList.length > 1 ? (
                  <span className="hidden items-center gap-1 text-[10px] text-ink-tertiary sm:inline-flex" title="按 J / K 快速切换接诊患者">
                    <kbd className="rounded border border-line bg-inset px-1 py-0.5 font-mono">J</kbd>
                    <span>/</span>
                    <kbd className="rounded border border-line bg-inset px-1 py-0.5 font-mono">K</kbd>
                  </span>
                ) : null
              }
            />
            <div className="space-y-2 p-3">
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="absolute top-2 left-2 h-3.5 w-3.5 text-ink-faint" />
                  <Input aria-label="搜索患者姓名或主诉" value={search} onChange={e => setSearch(e.target.value)} placeholder="姓名或主诉…" className="pl-7" />
                </div>
                <Select
                  aria-label="接诊状态筛选"
                  value={filterStatus}
                  onChange={e => setFilterStatus(e.target.value as 'ALL' | 'PAID' | 'DONE')}
                  className="w-24"
                >
                  <option value="ALL">全部</option>
                  <option value="PAID">待接诊</option>
                  <option value="DONE">已结诊</option>
                </Select>
              </div>

              {regs.isLoading ? (
                <LoadingState />
              ) : regs.isError ? (
                <ErrorState title="接诊队列加载失败" onRetry={() => void regs.refetch()} />
              ) : regList.length === 0 ? (
                <EmptyState title="暂无匹配患者" />
              ) : (
                <div className="max-h-[420px] space-y-1.5 overflow-y-auto">
                  {regList.map(r => {
                    const rid = asNumber(r.registration_id)
                    const active = rid === selectedRegId
                    return (
                      <button
                        key={rid}
                        type="button"
                        onClick={() => setSelectedRegId(rid)}
                        className={cn(
                          'w-full rounded border p-2.5 text-left transition-colors cursor-pointer',
                          active ? 'border-signal bg-signal-wash/60' : 'border-line bg-surface hover:bg-hover'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-ink">{asText(r.patient_name)}</span>
                          <Badge tone={asText(r.status) === 'DONE' ? 'verified' : 'signal'}>{humanStatus(asText(r.status))}</Badge>
                        </div>
                        <div className="mt-1 truncate text-[11px] text-ink-tertiary">{asText(r.chief_complaint, '待完善主诉')}</div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="AI 接管待办任务" action={<Badge tone="ai">{agentTasks.isError ? '加载失败' : asArray(agentTasks.data).length}</Badge>} />
            <div className="space-y-2 p-3">
              {agentTasks.isLoading ? (
                <LoadingState />
              ) : agentTasks.isError ? (
                <ErrorState
                  title="接管任务加载失败"
                  description={agentTasks.error instanceof Error ? agentTasks.error.message : undefined}
                  onRetry={() => void agentTasks.refetch()}
                />
              ) : asArray(agentTasks.data).length === 0 ? (
                <div className="text-center text-[11px] text-ink-tertiary py-3">暂无待处理协同任务</div>
              ) : (
                asArray(agentTasks.data).map(t => (
                  <div key={asNumber(t.task_id)} className="rounded border border-line bg-raised p-2.5 text-xs space-y-1.5">
                    <div className="font-medium text-ink">{asText(t.title ?? t.task_type, '未命名协同任务')}</div>
                    <div className="text-[11px] text-ink-tertiary">{asText(t.description ?? t.detail ?? t.payload_json, '任务详情未填写')}</div>
                    <Button
                      size="xs"
                      variant="primary"
                      disabled={!asNumber(t.suggestion_id)}
                      loading={resolveTask.isPending}
                      onClick={() => resolveTask.mutate(t)}
                    >
                      {asNumber(t.red_flag) === 1 ? '升级急诊处置' : '确认接管'}
                    </Button>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </aside>

        {/* 中栏：结构化病历 / 检查与处方 / 我的排班 */}
        <div className="lg:col-span-5">
          <Panel>
            <Tabs value={centerTab} onValueChange={setCenterTab}>
              <TabsList>
                <TabsTrigger value="emr">
                  <FileCheck2 className="h-3.5 w-3.5" />
                  结构化病历
                </TabsTrigger>
                <TabsTrigger value="orders">
                  <FlaskConical className="h-3.5 w-3.5" />
                  检查与处方
                </TabsTrigger>
                <TabsTrigger value="schedule">
                  <Calendar className="h-3.5 w-3.5" />
                  我的出诊排班
                </TabsTrigger>
              </TabsList>

              <TabsContent value="emr" className="p-4 space-y-3">
                {!activeReg ? (
                  <EmptyState title="请从左侧选择待诊患者" />
                ) : recordDetail.isError ? (
                  <ErrorState title="病历加载失败" description="病历未能加载，为避免覆盖已有记录，暂不开放编辑。" onRetry={() => void recordDetail.refetch()} />
                ) : (
                  <>
                    <div className="grid gap-3">
                      <Field label="主诉">
                        <Input
                          aria-label="主诉"
                          disabled={isDone}
                          value={emr.chief_complaint}
                          onChange={e => setEmr(p => ({ ...p, chief_complaint: e.target.value }))}
                        />
                      </Field>
                      <Field label="现病史">
                        <Textarea
                          aria-label="现病史"
                          rows={3}
                          disabled={isDone}
                          value={emr.present_illness}
                          onChange={e => setEmr(p => ({ ...p, present_illness: e.target.value }))}
                        />
                      </Field>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="既往史">
                          <Input
                            aria-label="既往史"
                            disabled={isDone}
                            value={emr.past_history}
                            onChange={e => setEmr(p => ({ ...p, past_history: e.target.value }))}
                          />
                        </Field>
                        <Field label="过敏史">
                          <Input
                            aria-label="过敏史"
                            disabled={isDone}
                            value={emr.allergy_history}
                            onChange={e => setEmr(p => ({ ...p, allergy_history: e.target.value }))}
                          />
                        </Field>
                      </div>
                      <Field label="辅助检查">
                        <Textarea
                          aria-label="辅助检查"
                          rows={2}
                          disabled={isDone}
                          value={emr.assistant_exam}
                          onChange={e => setEmr(p => ({ ...p, assistant_exam: e.target.value }))}
                        />
                      </Field>
                      <Field label="临床初步诊断" required>
                        <Input
                          aria-label="临床初步诊断"
                          required
                          disabled={isDone}
                          value={emr.diagnosis}
                          onChange={e => setEmr(p => ({ ...p, diagnosis: e.target.value }))}
                          placeholder="如：急性上呼吸道感染"
                        />
                      </Field>
                      <Field label="处理意见与医嘱">
                        <Textarea
                          aria-label="处理意见与医嘱"
                          rows={2}
                          disabled={isDone}
                          value={emr.treatment}
                          onChange={e => setEmr(p => ({ ...p, treatment: e.target.value }))}
                        />
                      </Field>
                    </div>

                    {!isDone ? (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-line">
                        <Button onClick={() => saveRecord.mutate()} loading={saveRecord.isPending}>
                          保存草稿
                        </Button>
                        <Button
                          variant="primary"
                          disabled={!clinicalText(emr.diagnosis) || !clinicalText(emr.treatment)}
                          title={!clinicalText(emr.diagnosis) || !clinicalText(emr.treatment) ? '签署归档前必须填写临床初步诊断与处理意见' : undefined}
                          onClick={() => setSubmitOpen(true)}
                          loading={submitRecord.isPending}
                        >
                          签署归档
                        </Button>
                        <Button
                          variant="verified"
                          disabled={!clinicalText(emr.diagnosis)}
                          title={!clinicalText(emr.diagnosis) ? '填写临床初步诊断后方可结诊' : undefined}
                          onClick={() => setFinishOpen(true)}
                          loading={finishVisit.isPending}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          完成接诊
                        </Button>
                        {!clinicalText(emr.diagnosis) ? (
                          <span className="self-center text-[11px] text-caution">临床初步诊断为必填，填写后方可签署归档与结诊</span>
                        ) : null}
                      </div>
                    ) : (
                      <div className="space-y-2 rounded border border-line bg-raised p-3">
                        <div className="text-xs font-semibold text-ink">病历已归档 · 追加修订附注</div>
                        <div className="flex gap-2">
                          <Input
                            aria-label="病历修订附注"
                            value={amendText}
                            onChange={e => setAmendText(e.target.value)}
                            placeholder="填写补充说明或随访修正…"
                          />
                          <Button variant="primary" disabled={!amendText.trim()} onClick={() => amendRecord.mutate()} loading={amendRecord.isPending}>
                            追加附注
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </TabsContent>

              <TabsContent value="orders" className="p-4 space-y-4">
                {!activeReg ? (
                  <EmptyState title="请先选择就诊患者" />
                ) : (
                  <>
                    {/* 检查检验开立 */}
                    <div className="space-y-2 rounded border border-line bg-raised p-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <ClipboardList className="h-3.5 w-3.5 text-signal" />
                        开立检查 / 检验申请
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Select
                          aria-label="检查目录项目"
                          className="sm:col-span-2"
                          value={examForm.itemCode}
                          onChange={e => setExamForm(f => ({ ...f, itemCode: e.target.value }))}
                        >
                          <option value="">请选择检查目录项目</option>
                          {asArray(examCatalog.data).map(row => (
                            <option key={asText(row.code)} value={asText(row.code)}>
                              {asText(row.name)}（{asText(row.code)}，¥{asNumber(row.fee).toFixed(2)}）
                            </option>
                          ))}
                        </Select>
                        <Button variant="primary" disabled={isDone || !examForm.itemCode} onClick={() => orderExam.mutate()} loading={orderExam.isPending}>
                          开立检查
                        </Button>
                      </div>
                      {examCatalog.isPending ? <p className="text-[11px] text-ink-tertiary">检查目录加载中…</p> : null}
                      {examCatalog.isError ? <ErrorState title="检查目录加载失败" onRetry={() => void examCatalog.refetch()} /> : null}
                      <p className="text-[11px] text-ink-tertiary">费用以医院检查目录为准，由服务端统一计价。</p>
                      {examOrders.isError ? <ErrorState title="检查单加载失败" onRetry={() => void examOrders.refetch()} /> : null}
                      {asArray(examOrders.data).map((ex, i) => (
                        <div key={i} className="flex items-center justify-between rounded bg-surface px-2.5 py-1.5 text-xs border border-line">
                          <span>
                            {asText(ex.item_name)} ({asText(ex.item_code)})
                          </span>
                          <Badge tone={asText(ex.status) === 'DONE' ? 'verified' : 'caution'}>{humanStatus(asText(ex.status))}</Badge>
                        </div>
                      ))}
                    </div>

                    {/* 药品检索与电子处方 */}
                    <div className="space-y-2 rounded border border-line bg-raised p-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <Pill className="h-3.5 w-3.5 text-signal" />
                        药品目录检索与处方开具（含交叉过敏拦截）
                      </div>
                      <Input
                        aria-label="搜索药品名称、成分或编码"
                        value={drugQuery}
                        onChange={e => setDrugQuery(e.target.value)}
                        placeholder="搜索药品名称 / 成分 / 编码…"
                      />
                      {drugs.isError ? <ErrorState title="药品目录加载失败" onRetry={() => void drugs.refetch()} /> : null}
                      <div className="max-h-36 overflow-y-auto grid gap-1.5 sm:grid-cols-2">
                        {asArray(drugs.data).map(d => {
                          const did = asNumber(d.id)
                          const active = selectedDrug && asNumber(selectedDrug.id) === did
                          return (
                            <button
                              key={did || asText(d.code)}
                              type="button"
                              onClick={() => setSelectedDrug(d)}
                              className={cn(
                                'rounded border px-2.5 py-1.5 text-left text-[11px] cursor-pointer',
                                active ? 'border-signal bg-signal-wash text-signal font-medium' : 'border-line bg-surface hover:bg-hover'
                              )}
                            >
                              <div className="font-semibold text-ink">{asText(d.name)}</div>
                              <div className="text-ink-tertiary">
                                {asText(d.spec)} · ¥{asText(d.price)}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-5">
                        <Input
                          value={rxForm.dosage}
                          onChange={e => setRxForm(f => ({ ...f, dosage: e.target.value }))}
                          placeholder="单次用量（必填）"
                          aria-label="单次用量"
                        />
                        <Input
                          value={rxForm.frequency}
                          onChange={e => setRxForm(f => ({ ...f, frequency: e.target.value }))}
                          placeholder="频次（必填）"
                          aria-label="用药频次"
                        />
                        <Input
                          value={rxForm.qty}
                          onChange={e => setRxForm(f => ({ ...f, qty: e.target.value }))}
                          placeholder="数量（必填）"
                          aria-label="药品数量"
                          inputMode="decimal"
                        />
                        <Input
                          value={rxForm.days}
                          onChange={e => setRxForm(f => ({ ...f, days: e.target.value }))}
                          placeholder="天数（必填）"
                          aria-label="用药天数"
                          inputMode="numeric"
                        />
                        <Button
                          variant="primary"
                          disabled={
                            isDone ||
                            !selectedDrug ||
                            !rxForm.dosage.trim() ||
                            !rxForm.frequency.trim() ||
                            !(Number(rxForm.qty) > 0) ||
                            !(Number(rxForm.days) > 0)
                          }
                          onClick={() => issueRx.mutate()}
                          loading={issueRx.isPending}
                        >
                          开具处方
                        </Button>
                      </div>
                      {rxList.isError ? <ErrorState title="处方加载失败" onRetry={() => void rxList.refetch()} /> : null}
                      {asArray(rxList.data).map((rx, i) => (
                        <div key={i} className="rounded bg-surface px-2.5 py-1.5 text-xs border border-line">
                          处方 #{asText(rx.id)} · {humanStatus(asText(rx.status))}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </TabsContent>

              <TabsContent value="schedule" className="p-4 space-y-2">
                {schedules.isError ? (
                  <ErrorState title="出诊排班加载失败" onRetry={() => void schedules.refetch()} />
                ) : asArray(schedules.data).length === 0 ? (
                  <EmptyState title="未来 7 日暂无个人排班" />
                ) : (
                  asArray(schedules.data).map(s => {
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
                          <Button size="xs" loading={addQuota.isPending} onClick={() => addQuota.mutate(sid)}>
                            加号 +2
                          </Button>
                          <Button size="xs" variant="caution" loading={suspendSchedule.isPending} onClick={() => setPendingSuspend(s)}>
                            停诊/恢复
                          </Button>
                        </div>
                      </div>
                    )
                  })
                )}
              </TabsContent>

              {!['emr', 'orders', 'schedule'].includes(centerTab) ? (
                <div className="p-4">
                  <EmptyState title="页面不存在" description="该页面不存在或已被移动，请从上方标签重新选择。" />
                </div>
              ) : null}
            </Tabs>
          </Panel>
        </div>

        {/* 右栏：AI Copilot 循证溯源 + 耗时分布 */}
        <div className="space-y-3 lg:col-span-4">
          {evidence.isError ? (
            <ErrorState title="循证依据加载失败" onRetry={() => void evidence.refetch()} />
          ) : (
            <EvidencePanel view={evidence.data} scope="CLINICAL" citations={evidence.data?.citations} title="AI Copilot 循证依据" />
          )}

          {chartData.length > 0 ? (
            <Panel>
              <PanelHeader title="工具调用耗时分布（ms）" />
              <div
                className="h-44 p-3"
                role="img"
                aria-label={`工具调用耗时分布柱状图，共 ${chartData.length} 个步骤：${chartData.map(d => `${d.name} ${d.ms} 毫秒`).join('，')}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} width={35} />
                    <Tooltip />
                    <Bar dataKey="ms" fill="var(--agent)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={submitOpen}
        onOpenChange={setSubmitOpen}
        title="确认签署归档？"
        description="签署后病历将正式归档，后续只能以追加附注方式修订。请确认临床初步诊断与处理意见无误。"
        confirmLabel="确认签署归档"
        loading={submitRecord.isPending}
        onConfirm={() => submitRecord.mutate()}
      />
      <ConfirmDialog
        open={finishOpen}
        onOpenChange={setFinishOpen}
        title="确认完成接诊（结诊）？"
        description={activeReg ? `将结束 ${asText(activeReg.patient_name, '该患者')} 的本次接诊，结诊后病历表单将锁定。` : undefined}
        confirmLabel="确认结诊"
        loading={finishVisit.isPending}
        onConfirm={() => finishVisit.mutate()}
      />
      <ConfirmDialog
        open={pendingSuspend !== null}
        onOpenChange={open => {
          if (!open) setPendingSuspend(null)
        }}
        title="确认停诊/恢复该排班？"
        description={
          pendingSuspend
            ? `将切换 ${asText(pendingSuspend.work_date)} ${asText(pendingSuspend.period)} · ${asText(pendingSuspend.department_name)} 排班的出诊状态（当前状态：${humanStatus(asText(pendingSuspend.status))}，余号 ${asText(pendingSuspend.remain_num)}）。停诊后患者将无法预约该时段。`
            : undefined
        }
        confirmLabel="确认切换"
        danger
        loading={suspendSchedule.isPending}
        onConfirm={() => {
          if (pendingSuspend) suspendSchedule.mutate(asNumber(pendingSuspend.id))
        }}
      />
    </div>
  )
}
