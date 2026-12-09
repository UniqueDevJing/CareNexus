import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, Calendar, Check, ClipboardList, FileText, Pill, PlusCircle,
  RefreshCw, Search, ShieldAlert, Sparkles, Stethoscope, TestTube
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asBoolean, asNumber, asRows, asText, dateText, humanStatus, periodText, registrationStatus, type Row } from '../lib/types'
import { EmptyState, PageHeader, QueryState, StatusPill } from '../components/Primitives'
import { EvidenceCapsules } from '../components/clinical/EvidenceCapsules'
import { Badge } from '../components/ui/badge'

export function DoctorConsultWorkbench() {
  const client = useQueryClient()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PAID' | 'DONE'>('ALL')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [activeTab, setActiveTab] = useState<'record' | 'exam' | 'rx' | 'tasks' | 'schedule'>('record')

  // 七段结构化病历状态
  const [chiefComplaint, setChiefComplaint] = useState('')
  const [presentIllness, setPresentIllness] = useState('')
  const [assistantExam, setAssistantExam] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [treatment, setTreatment] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [amendReason, setAmendReason] = useState('')
  const [amendContent, setAmendContent] = useState('')

  // 检查开立
  const [examName, setExamName] = useState('')
  const [examFee, setExamFee] = useState('120.00')

  // 处方与药品目录联想搜索
  const [drugQuery, setDrugQuery] = useState('')
  const [selectedDrug, setSelectedDrug] = useState<Row | null>(null)
  const [dosage, setDosage] = useState('1片')
  const [frequency, setFrequency] = useState('每日3次')
  const [days, setDays] = useState('3')
  const [quantity, setQuantity] = useState('1')

  const registrations = useQuery({
    queryKey: ['doctor', 'registrations'],
    queryFn: () => api.get<Row[]>('/doctor/registrations'),
    refetchInterval: 20000,
    refetchIntervalInBackground: false
  })
  const agentTasks = useQuery({
    queryKey: ['doctor', 'agent-tasks'],
    queryFn: () => api.get<Row[]>('/doctor/agent-tasks')
  })
  const drugs = useQuery({
    queryKey: ['doctor', 'drugs', drugQuery],
    enabled: activeTab === 'rx',
    queryFn: () => api.get<Row[]>('/doctor/drugs', { q: drugQuery.trim() })
  })

  const rows = asRows(registrations.data)
  const filteredRows = useMemo(() => {
    return rows.filter(row => {
      const st = registrationStatus(row)
      if (statusFilter !== 'ALL' && st !== statusFilter) return false
      if (!search.trim()) return true
      const q = search.trim().toLowerCase()
      return asText(row.patient_name, '').toLowerCase().includes(q)
        || asText(row.chief_complaint, '').toLowerCase().includes(q)
        || String(row.registration_id || '').includes(q)
    })
  }, [rows, statusFilter, search])

  const selected = useMemo(
    () => rows.find(r => asNumber(r.registration_id) === selectedId) || filteredRows[0] || null,
    [rows, selectedId, filteredRows]
  )
  const activeRegId = asNumber(selected?.registration_id, 0) || null

  const examsQuery = useQuery({
    queryKey: ['doctor', 'exams', activeRegId],
    enabled: Boolean(activeRegId),
    queryFn: () => api.get<Row[]>('/doctor/exam-orders', { registrationId: activeRegId })
  })
  const rxQuery = useQuery({
    queryKey: ['doctor', 'rx', activeRegId],
    enabled: Boolean(activeRegId),
    queryFn: () => api.get<Row[]>('/doctor/prescriptions', { registrationId: activeRegId })
  })

  useEffect(() => {
    if (!selected) return
    setChiefComplaint(asText(selected.chief_complaint, ''))
    setPresentIllness(asText(selected.present_illness, '') || asText(selected.present_illness_draft, ''))
    setAssistantExam(asText(selected.assistant_exam, ''))
    setDiagnosis(asText(selected.diagnosis, ''))
    setTreatment(asText(selected.treatment, ''))
    setActionNotice('')
  }, [selected?.registration_id])

  const saveDraft = useMutation({
    mutationFn: () => api.post<Row>('/doctor/record/save', {
      id: selected?.record_id || undefined,
      registration_id: activeRegId,
      patient_id: selected?.patient_id,
      chief_complaint: chiefComplaint.trim(),
      present_illness: presentIllness.trim(),
      past_history: asText(selected?.past_history, ''),
      allergy_history: asText(selected?.allergic_history, ''),
      assistant_exam: assistantExam.trim(),
      diagnosis: diagnosis.trim(),
      treatment: treatment.trim()
    }),
    onSuccess: () => {
      setActionNotice('病历草稿已保存。')
      client.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    }
  })

  const finishVisit = useMutation({
    mutationFn: () => api.post('/doctor/registration/done', undefined, { registrationId: activeRegId }),
    onSuccess: () => {
      setActionNotice('病历已提交并完成本次接诊。')
      toast.success('病历已锁定归档，本次接诊已完成')
      client.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    },
    onError: err => toast.error((err as Error)?.message || '提交结诊失败')
  })

  const amendRecord = useMutation({
    mutationFn: () => api.post('/doctor/record/amend', {
      recordId: selected?.record_id,
      reason: amendReason.trim(),
      content: amendContent.trim()
    }),
    onSuccess: () => {
      setAmendReason('')
      setAmendContent('')
      setActionNotice('已追加病历更正说明（原提交病历保持只读）。')
      toast.success('已追加病历更正说明')
      client.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    },
    onError: err => toast.error((err as Error)?.message || '追加更正说明失败')
  })

  const createExam = useMutation({
    mutationFn: () => api.post('/doctor/exam-orders', {
      registrationId: activeRegId,
      patientId: selected?.patient_id,
      itemName: examName.trim(),
      fee: Number(examFee)
    }),
    onSuccess: () => {
      setExamName('')
      setActionNotice('检查申请已开立并生成待缴费账单。')
      toast.success('检查申请已开立')
      client.invalidateQueries({ queryKey: ['doctor', 'exams', activeRegId] })
    },
    onError: err => toast.error((err as Error)?.message || '开立检查失败')
  })

  const createRx = useMutation({
    mutationFn: () => {
      if (!selectedDrug) throw new Error('请先从药品目录选择药品')
      return api.post('/doctor/prescriptions', {
        registrationId: activeRegId,
        patientId: selected?.patient_id,
        note: diagnosis.trim() || '门诊对症治疗',
        items: [{
          drugCode: selectedDrug.code,
          drugName: selectedDrug.name,
          dosage: dosage.trim(),
          frequency: frequency.trim(),
          days: Number(days),
          quantity: Number(quantity),
          unitPrice: selectedDrug.price
        }]
      })
    },
    onSuccess: () => {
      setSelectedDrug(null)
      setDrugQuery('')
      setActionNotice('处方已开立，已通过成分级过敏校验并生成待缴费账单。')
      toast.success('处方已开立并通过过敏交叉校验')
      client.invalidateQueries({ queryKey: ['doctor', 'rx', activeRegId] })
    },
    onError: err => toast.error((err as Error)?.message || '处方开立被拦截')
  })

  const resolveTask = useMutation({
    mutationFn: (payload: { suggestionId: number; action: 'CONFIRM' | 'REJECT'; note: string }) =>
      api.post('/doctor/agent-tasks/resolve', payload),
    onSuccess: () => {
      setActionNotice('临床接管任务已处理。')
      toast.success('临床接管任务已处理')
      client.invalidateQueries({ queryKey: ['doctor', 'agent-tasks'] })
    },
    onError: err => toast.error(err instanceof Error ? err.message : '临床接管任务处理失败')
  })

  const mySchedules = useQuery({
    queryKey: ['doctor', 'schedules'],
    enabled: activeTab === 'schedule',
    queryFn: () => api.get<Row[]>('/doctor/schedules')
  })

  const addDoctorQuota = useMutation({
    mutationFn: (scheduleId: number) => api.post('/doctor/schedules/add-quota', undefined, { scheduleId, delta: 5 }),
    onSuccess: () => {
      toast.success('已增加 5 个弹性号源，系统将自动顺位唤醒候补患者')
      client.invalidateQueries({ queryKey: ['doctor', 'schedules'] })
    },
    onError: err => toast.error((err as Error)?.message || '加号失败')
  })

  const suspendDoctorSchedule = useMutation({
    mutationFn: (scheduleId: number) => api.post<Row>('/doctor/schedules/suspend', undefined, { scheduleId, reason: '医生临时急会诊/突发停诊' }),
    onSuccess: res => {
      const affected = asNumber(res?.affectedCount, 0)
      toast.success(affected > 0 ? `已停诊并向服务台派发 ${affected} 位患者的改约协调任务` : '该时段已设为停诊')
      client.invalidateQueries({ queryKey: ['doctor', 'schedules'] })
    },
    onError: err => toast.error((err as Error)?.message || '停诊操作失败')
  })

  const factRows = asRows(selected?.facts)
  const drugRows = asRows(drugs.data)
  const taskRows = asRows(agentTasks.data)
  const isLocked = asText(selected?.record_status) === 'SUBMITTED' || registrationStatus(selected || {}) === 'DONE'

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="临床工作台"
        title="接诊队列"
        description="左侧选定待诊患者，中间核对 AI 整理的结构化证据链与过敏红标，右侧完成病历与医嘱。"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="button button--quiet"
              onClick={() => setActiveTab('tasks')}
            >
              <AlertTriangle size={15} />
              临床接管任务 ({taskRows.length})
            </button>
            <button
              type="button"
              className="button button--quiet"
              onClick={() => registrations.refetch()}
            >
              <RefreshCw size={15} />
              刷新队列
            </button>
          </div>
        }
      />

      <section className="panel !p-0 overflow-hidden">
        {selected && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#f9f8f4] border-b border-[#e2dfd7]">
            <div className="flex flex-wrap items-center gap-2.5">
              <strong className="text-base font-semibold text-[#141d1b]">{asText(selected.patient_name)}</strong>
              <span className="text-xs text-[#414d4a]">
                {asText(selected.gender, '未知')} · {selected.age ? `${selected.age} 岁` : '年龄未填'}
              </span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#e5f1f2] text-[#0f5c63] font-medium">
                {asText(selected.department)}
              </span>
              <span className="text-xs text-[#53615e] tabular-nums">
                挂号单 #{asNumber(selected.registration_id)}
              </span>
              <span className="text-xs text-[#53615e] tabular-nums">
                {dateText(selected.work_date)} {periodText(selected.period)}
              </span>
            </div>
            {asText(selected.allergic_history, '').trim() ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-[#fef2f1] text-[#b42318] border border-[#b42318]/20">
                <ShieldAlert size={13} />
                过敏史：{asText(selected.allergic_history)}
              </span>
            ) : (
              <span className="text-xs text-[#53615e]">暂无过敏史登记</span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 items-start divide-y xl:divide-y-0 xl:divide-x divide-[#e2dfd7]">
          {/* 左栏：待诊队列 */}
          <div className="xl:col-span-3 p-4 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#141d1b]">今日候诊 ({filteredRows.length})</h2>
            <select
              className="text-xs px-2 py-1 rounded border border-[#e2dfd7] bg-[#ffffff]"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="ALL">全部</option>
              <option value="PAID">待接诊</option>
              <option value="DONE">已结诊</option>
            </select>
          </div>
          <div className="relative mb-3">
            <Search size={14} className="absolute left-2.5 top-2.5 text-[#53615e]" />
            <input
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#e2dfd7] bg-[#f9f8f4]"
              placeholder="搜索姓名或主诉"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <QueryState query={registrations} onRetry={() => registrations.refetch()}>
            {filteredRows.length ? (
              <div className="flex flex-col gap-2">
                {filteredRows.map(row => {
                  const regId = asNumber(row.registration_id)
                  const active = regId === activeRegId
                  const st = registrationStatus(row)
                  return (
                    <button
                      key={regId}
                      type="button"
                      onClick={() => { setSelectedId(regId); if (activeTab === 'tasks') setActiveTab('record') }}
                      className={`w-full text-left p-3 rounded-xl border transition-all ${
                        active ? 'bg-[#e5f1f2]/50 border-[#0f5c63] shadow-xs' : 'bg-[#ffffff] border-[#e2dfd7] hover:border-[#c5c1b6]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm font-semibold text-[#141d1b]">{asText(row.patient_name)}</strong>
                        <StatusPill value={humanStatus(st)} tone={st === 'DONE' ? 'positive' : row.red_flag ? 'danger' : 'neutral'} />
                      </div>
                      <p className="text-xs text-[#414d4a] mt-1 line-clamp-1">{asText(row.chief_complaint, '未填写主诉')}</p>
                      <div className="flex items-center justify-between mt-1.5 text-[11px] text-[#53615e]">
                        <span>{dateText(row.work_date)} {periodText(row.period)}</span>
                        <span>#{regId}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : (
              <EmptyState icon={<Stethoscope size={18} />} title="暂无待诊患者" description="当前条件下没有匹配的挂号单。" />
            )}
          </QueryState>
          </div>

          {/* 中栏：患者全息证据链 */}
          <div className="xl:col-span-4 p-5 min-w-0">
            {selected ? (
              <div>
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#e2dfd7]">
                  <h2 className="text-sm font-semibold text-[#141d1b]">患者全息证据链</h2>
                  <span className="text-xs text-[#53615e]">辅助决策 · 不替代诊断</span>
                </div>

              {asText(selected.allergic_history, '').trim() && (
                <div className="mb-3 p-3 rounded-lg bg-[#fef2f1] border border-[#b42318]/25 text-[#b42318] text-xs flex items-start gap-2">
                  <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-semibold">过敏史高危警示</strong>
                    <span>{asText(selected.allergic_history)}（开具处方时将自动触发成分级交叉拦截）</span>
                  </div>
                </div>
              )}

              <div className="mb-4">
                <span className="text-xs font-medium text-[#53615e]">既往病史</span>
                <p className="text-sm text-[#141d1b] mt-1 p-2.5 rounded-lg bg-[#f9f8f4] border border-[#e2dfd7]">
                  {asText(selected.past_history, '患者未登记既往慢病史')}
                </p>
              </div>

              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#53615e]">预问诊结构化事实链 ({factRows.length})</span>
                  {Boolean(selected.present_illness_draft) && !isLocked && (
                    <button
                      type="button"
                      className="text-xs text-[#0f5c63] font-medium inline-flex items-center gap-1 hover:underline"
                      onClick={() => setPresentIllness(asText(selected.present_illness_draft, ''))}
                    >
                      <Sparkles size={12} />填入现病史草稿
                    </button>
                  )}
                </div>
                <EvidenceCapsules
                  key={activeRegId ?? 'none'}
                  facts={factRows}
                  onQuote={!isLocked ? snippet => {
                    setPresentIllness(prev => prev ? `${prev}；${snippet}` : snippet)
                    toast.success('已引用该条证据到现病史')
                  } : undefined}
                />
              </div>

              <div>
                <span className="text-xs font-medium text-[#53615e]">智能分诊依据</span>
                <p className="text-xs text-[#414d4a] mt-1 leading-relaxed p-2.5 rounded-lg bg-[#f9f8f4] border border-[#e2dfd7]">
                  {asText(selected.reason, '无分诊说明')}
                </p>
              </div>
            </div>
          ) : (
            <EmptyState icon={<FileText size={18} />} title="未选择患者" description="请从左侧待诊队列中点击一位患者查看完整证据链。" />
          )}
          </div>

          {/* 右栏：临床操作台（病历 / 检查 / 处方 / 接管任务） */}
          <div className="xl:col-span-5 p-5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 pb-3 mb-4 border-b border-[#E2E8F0]">
              {[
                { id: 'record', label: '结构化病历', icon: ClipboardList },
                { id: 'exam', label: '开立检查', icon: TestTube },
                { id: 'rx', label: '药品处方', icon: Pill },
                { id: 'tasks', label: `临床接管 (${taskRows.length})`, icon: AlertTriangle },
                { id: 'schedule', label: '排班与加号', icon: Calendar }
              ].map(tab => {
                const Icon = tab.icon
                const active = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => { setActiveTab(tab.id as typeof activeTab); setActionNotice('') }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active ? 'bg-[#0f5c63] text-white' : 'bg-[#f9f8f4] text-[#414d4a] hover:bg-[#efede6]'
                    }`}
                  >
                    <Icon size={14} />
                    {tab.label}
                  </button>
                )
              })}
            </div>

          {actionNotice && (
            <div className="mb-3 p-2.5 rounded-lg bg-[#e9f7f0] text-[#0b6e44] text-xs flex items-center gap-2">
              <Check size={14} />
              {actionNotice}
            </div>
          )}

          {activeTab === 'schedule' && (
            <div className="flex flex-col gap-3">
              <div className="p-3 rounded-xl border border-[#e2dfd7] bg-[#f9f8f4] text-xs text-[#414d4a]">
                本人未来 7 日出诊排班与同科候补人数：应对高峰可点击「+5 临诊加号」（单时段上限 35 号）并自动唤醒候补队列；遇突发急会诊可点击「突发停诊」，系统将自动向服务台派发改约协调任务。
              </div>
              <QueryState query={mySchedules}>
                <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
                  {asRows(mySchedules.data).map(row => {
                    const id = asNumber(row.id)
                    const active = asNumber(row.status, 1) === 1
                    const waitCount = asNumber(row.waitlist_count, 0)
                    return (
                      <div key={String(id)} className="p-3 rounded-xl border border-[#e2dfd7] bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-[#141d1b]">
                            {dateText(row.work_date)} · {periodText(row.period)} · {asText(row.department_name)}
                          </div>
                          <div className="text-[#53615e] mt-0.5 tabular-nums">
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
          )}

          {activeTab === 'tasks' && (
            <div className="flex flex-col gap-3">
              {taskRows.length ? taskRows.map(task => (
                <div key={String(task.task_id)} className="p-3 rounded-xl border border-[#e2dfd7] bg-[#f9f8f4]">
                  <div className="flex items-center justify-between">
                    <strong className="text-sm text-[#141d1b]">{asText(task.patient_name)} · {asText(task.title)}</strong>
                    <StatusPill value={asBoolean(task.red_flag) ? '危急优先' : '待复核'} tone={asBoolean(task.red_flag) ? 'danger' : 'warning'} />
                  </div>
                  <p className="text-xs text-[#414d4a] mt-1">{asText(task.reason || task.detail)}</p>
                  {Boolean(task.suggestion_id) && (
                    <div className="flex gap-2 mt-2.5">
                      <button
                        type="button"
                        className="button button--primary"
                        disabled={resolveTask.isPending}
                        onClick={() => resolveTask.mutate({ suggestionId: asNumber(task.suggestion_id), action: 'CONFIRM', note: '医生确认就诊方向' })}
                      >
                        确认分诊
                      </button>
                      <button
                        type="button"
                        className="button button--quiet"
                        disabled={resolveTask.isPending}
                        onClick={() => resolveTask.mutate({ suggestionId: asNumber(task.suggestion_id), action: 'REJECT', note: '建议线下人工进一步分流' })}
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
          )}

          {activeTab === 'record' && selected && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FCFCFA] p-4 shadow-2xs flex flex-col gap-3">
              {/* 拟物电子病历单据抬头 */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-dashed border-[#CBD5E1]">
                <div>
                  <span className="text-[11px] font-medium text-[#64748B]">CareNexus 门诊电子病历单</span>
                  <div className="text-sm font-semibold text-[#0F172A]">
                    {asText(selected.department)} · {asText(selected.patient_name)}
                  </div>
                </div>
                <Badge variant={isLocked ? 'success' : 'teal'}>
                  {isLocked ? '已签名锁定' : '病历草稿'}
                </Badge>
              </div>

              {!isLocked && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#64748B]">快捷模板：</span>
                  {[
                    { label: '消化溃疡', exam: '建议完善 C13 呼气试验及电子胃镜检查', dx: '十二指肠溃疡待查', tx: '抑酸护胃对症治疗，清淡规律饮食，2周后复诊' },
                    { label: '上感发热', exam: '查血常规 + CRP，排除下呼吸道感染', dx: '急性上呼吸道感染', tx: '多饮水注意休息，对症退热止咳，症状加重随时复诊' },
                    { label: '急性胃肠炎', exam: '查大便常规 + 电解质，评估脱水情况', dx: '急性胃肠炎', tx: '口服补液盐防脱水，清淡流食，必要时复诊' }
                  ].map(tpl => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        if (!assistantExam.trim()) setAssistantExam(tpl.exam)
                        setDiagnosis(tpl.dx)
                        setTreatment(tpl.tx)
                        toast.info(`已套用「${tpl.label}」门诊模板`)
                      }}
                      className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px] text-[#475569] hover:border-[#0B5D66] hover:text-[#0B5D66] transition-colors"
                    >
                      + {tpl.label}
                    </button>
                  ))}
                </div>
              )}

              <label className="input-field">
                <span>① 主诉（已基于结构化事实预填）</span>
                <input disabled={isLocked} value={chiefComplaint} onChange={e => setChiefComplaint(e.target.value)} />
              </label>
              <label className="input-field">
                <span>② 现病史（包含起病与阴性排除项）</span>
                <textarea rows={3} disabled={isLocked} value={presentIllness} onChange={e => setPresentIllness(e.target.value)} />
              </label>
              <label className="input-field">
                <span>⑤ 辅助检查</span>
                <textarea rows={2} disabled={isLocked} value={assistantExam} onChange={e => setAssistantExam(e.target.value)} />
              </label>
              <label className="input-field">
                <span>⑥ 临床诊断</span>
                <input disabled={isLocked} value={diagnosis} onChange={e => setDiagnosis(e.target.value)} placeholder="请填写明确诊断或待查方向" />
              </label>
              <label className="input-field">
                <span>⑦ 处理意见</span>
                <textarea rows={3} disabled={isLocked} value={treatment} onChange={e => setTreatment(e.target.value)} placeholder="请填写随访、用药或检查建议" />
              </label>
              {(saveDraft.isError || finishVisit.isError) && (
                <div className="form-error">
                  {((saveDraft.error || finishVisit.error) as Error)?.message || '操作未完成'}
                </div>
              )}
              {!isLocked && (
                <div className="flex justify-end gap-2 mt-2">
                  <button type="button" className="button button--quiet" disabled={saveDraft.isPending} onClick={() => saveDraft.mutate()}>
                    {saveDraft.isPending ? '保存中…' : '保存草稿'}
                  </button>
                  <button type="button" className="button button--primary" disabled={finishVisit.isPending} onClick={() => finishVisit.mutate()}>
                    {finishVisit.isPending ? '提交中…' : '提交病历并结诊'}
                  </button>
                </div>
              )}
              {isLocked && Boolean(selected?.record_id) && (
                <div className="mt-3 p-3.5 rounded-xl border border-[#e2dfd7] bg-[#f9f8f4] flex flex-col gap-2.5">
                  <div className="text-xs font-semibold text-[#141d1b]">已锁定病历 · 追加更正说明</div>
                  <input
                    className="px-3 py-2 text-xs rounded-lg border border-[#e2dfd7] bg-[#ffffff]"
                    placeholder="更正原因（如：补充化验回报结果）"
                    value={amendReason}
                    onChange={e => setAmendReason(e.target.value)}
                  />
                  <textarea
                    rows={2}
                    className="px-3 py-2 text-xs rounded-lg border border-[#e2dfd7] bg-[#ffffff]"
                    placeholder="补充或更正说明内容"
                    value={amendContent}
                    onChange={e => setAmendContent(e.target.value)}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="button button--quiet"
                      disabled={amendRecord.isPending || !amendReason.trim() || !amendContent.trim()}
                      onClick={() => amendRecord.mutate()}
                    >
                      {amendRecord.isPending ? '提交中…' : '追加更正说明'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'exam' && selected && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-3 gap-2">
                <input
                  className="col-span-2 px-3 py-2 text-xs rounded-lg border border-[#e2dfd7] bg-[#ffffff]"
                  placeholder="检查项目（如：血常规、胸部CT、心电图）"
                  value={examName}
                  onChange={e => setExamName(e.target.value)}
                />
                <input
                  className="px-3 py-2 text-xs rounded-lg border border-[#e2dfd7] bg-[#ffffff]"
                  placeholder="费用"
                  value={examFee}
                  onChange={e => setExamFee(e.target.value)}
                />
              </div>
              {createExam.isError && <div className="form-error">{(createExam.error as Error).message}</div>}
              <button
                type="button"
                className="button button--primary"
                disabled={!examName.trim() || createExam.isPending}
                onClick={() => createExam.mutate()}
              >
                {createExam.isPending ? '开立中…' : '开立检查申请'}
              </button>
              <div className="border-t border-[#e2dfd7] pt-3">
                <h3 className="text-xs font-semibold text-[#53615e] mb-2">已开立检查 ({asRows(examsQuery.data).length})</h3>
                <div className="flex flex-col gap-2">
                  {asRows(examsQuery.data).map(ex => (
                    <div key={String(ex.id)} className="p-2.5 rounded-lg border border-[#e2dfd7] bg-[#f9f8f4] flex items-center justify-between text-xs">
                      <div>
                        <strong className="text-[#141d1b]">{asText(ex.item_name)}</strong>
                        <span className="block text-[#53615e]">{asText(ex.result_text, '等待检查结果')}</span>
                      </div>
                      <StatusPill value={humanStatus(ex.status)} tone={ex.status === 'RESULT_READY' ? 'positive' : 'neutral'} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'rx' && selected && (
            <div className="flex flex-col gap-3">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-2.5 text-[#53615e]" />
                <input
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#e2dfd7] bg-[#ffffff]"
                  placeholder="搜索药品目录（如：阿莫西林、布洛芬、奥美拉唑）"
                  value={drugQuery}
                  onChange={e => setDrugQuery(e.target.value)}
                />
              </div>
              {drugRows.length > 0 && (
                <div className="max-h-36 overflow-y-auto border border-[#e2dfd7] rounded-lg divide-y divide-[#e2dfd7] bg-[#ffffff]">
                  {drugRows.map(drug => (
                    <button
                      key={String(drug.code)}
                      type="button"
                      onClick={() => setSelectedDrug(drug)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-[#e5f1f2]/40 ${
                        selectedDrug?.code === drug.code ? 'bg-[#e5f1f2]' : ''
                      }`}
                    >
                      <span>
                        <strong className="text-[#141d1b]">{asText(drug.name)}</strong>
                        <span className="text-[#53615e] ml-2">({asText(drug.ingredient)} · {asText(drug.spec)})</span>
                      </span>
                      <span className="font-medium text-[#0f5c63]">¥{asText(drug.price)}</span>
                    </button>
                  ))}
                </div>
              )}
              {selectedDrug && (
                <div className="p-3 rounded-lg bg-[#e5f1f2]/40 border border-[#0f5c63]/20 text-xs">
                  已选药品：<strong>{asText(selectedDrug.name)}</strong> · ¥{asText(selectedDrug.price)} / {asText(selectedDrug.unit, '盒')}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="input-field"><span>每次用量</span><input value={dosage} onChange={e => setDosage(e.target.value)} /></label>
                <label className="input-field"><span>频次</span><input value={frequency} onChange={e => setFrequency(e.target.value)} /></label>
                <label className="input-field"><span>天数</span><input inputMode="numeric" value={days} onChange={e => setDays(e.target.value)} /></label>
                <label className="input-field"><span>数量</span><input inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
              </div>
              {createRx.isError && <div className="form-error">{(createRx.error as Error).message}</div>}
              <button
                type="button"
                className="button button--primary"
                disabled={!selectedDrug || createRx.isPending}
                onClick={() => createRx.mutate()}
              >
                {createRx.isPending ? '开方校验中…' : '开具处方（自动校验过敏史）'}
              </button>
              <div className="border-t border-[#e2dfd7] pt-3">
                <h3 className="text-xs font-semibold text-[#53615e] mb-2">已开立处方 ({asRows(rxQuery.data).length})</h3>
                <div className="flex flex-col gap-2">
                  {asRows(rxQuery.data).map(rx => (
                    <div key={String(rx.id)} className="p-2.5 rounded-lg border border-[#e2dfd7] bg-[#f9f8f4] text-xs">
                      <div className="flex items-center justify-between">
                        <strong>处方 #{String(rx.id)} · ¥{asText(rx.total_amount)}</strong>
                        <StatusPill value={humanStatus(rx.status)} tone={rx.status === 'DISPENSED' ? 'positive' : 'neutral'} />
                      </div>
                      <span className="block text-[#53615e] mt-1">
                        {asRows(rx.items).map(i => `${asText(i.drug_name)} ${asText(i.dosage)} ${asText(i.frequency)}`).join('；')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          </div>
        </div>
      </section>
    </div>
  )
}
