import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, Check, ClipboardList, FileText, Pill,
  RefreshCw, Search, ShieldAlert, Sparkles, Stethoscope, TestTube
} from 'lucide-react'
import { api } from '../lib/api'
import { asBoolean, asNumber, asRows, asText, dateText, humanStatus, periodText, registrationStatus, type Row } from '../lib/types'
import { EmptyState, PageHeader, Panel, QueryState, StatusPill } from '../components/Primitives'

export function DoctorConsultWorkbench() {
  const client = useQueryClient()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PAID' | 'DONE'>('ALL')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [activeTab, setActiveTab] = useState<'record' | 'exam' | 'rx' | 'tasks'>('record')

  // 七段结构化病历状态
  const [chiefComplaint, setChiefComplaint] = useState('')
  const [presentIllness, setPresentIllness] = useState('')
  const [assistantExam, setAssistantExam] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [treatment, setTreatment] = useState('')
  const [actionNotice, setActionNotice] = useState('')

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
      client.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    }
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
      client.invalidateQueries({ queryKey: ['doctor', 'exams', activeRegId] })
    }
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
      client.invalidateQueries({ queryKey: ['doctor', 'rx', activeRegId] })
    }
  })

  const resolveTask = useMutation({
    mutationFn: (payload: { suggestionId: number; action: 'CONFIRM' | 'REJECT'; note: string }) =>
      api.post('/doctor/agent-tasks/resolve', payload),
    onSuccess: () => {
      setActionNotice('临床接管任务已处理。')
      client.invalidateQueries({ queryKey: ['doctor', 'agent-tasks'] })
    }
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

      {selected && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border border-[#dbd8cf] bg-[#fffdfa]/95 backdrop-blur-xs shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <strong className="text-sm font-semibold text-[#19201f]">{asText(selected.patient_name)}</strong>
            <span className="text-xs text-[#5f6a68]">
              {asText(selected.gender, '未知')} · {selected.age ? `${selected.age} 岁` : '年龄未填'}
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-[#dfeef0] text-[#145c63] font-medium">
              {asText(selected.department)}
            </span>
            <span className="text-xs text-[#5f6a68] tabular-nums">
              挂号单 #{asNumber(selected.registration_id)}
            </span>
          </div>
          {asText(selected.allergic_history, '').trim() ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-[#fae6e2] text-[#a02c22] border border-[#a02c22]/20">
              <ShieldAlert size={13} />
              过敏史：{asText(selected.allergic_history)}
            </span>
          ) : (
            <span className="text-xs text-[#5f6a68]">暂无过敏史登记</span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch xl:h-[calc(100vh-13.5rem)] xl:min-h-[540px] xl:overflow-hidden">
        {/* 左栏：待诊队列 */}
        <Panel className="xl:col-span-3 xl:h-full xl:min-h-0 xl:overflow-y-auto">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#19201f]">今日候诊 ({filteredRows.length})</h2>
            <select
              className="text-xs px-2 py-1 rounded border border-[#dbd8cf] bg-[#fffdfa]"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="ALL">全部</option>
              <option value="PAID">待接诊</option>
              <option value="DONE">已结诊</option>
            </select>
          </div>
          <div className="relative mb-3">
            <Search size={14} className="absolute left-2.5 top-2.5 text-[#5f6a68]" />
            <input
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#dbd8cf] bg-[#faf8f3]"
              placeholder="搜索姓名、主诉或挂号单"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <QueryState query={registrations} onRetry={() => registrations.refetch()}>
            {filteredRows.length ? (
              <div className="flex flex-col gap-2 max-h-[620px] overflow-y-auto pr-1">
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
                        active ? 'bg-[#dfeef0]/50 border-[#1c5f66] shadow-xs' : 'bg-[#fffdfa] border-[#dbd8cf] hover:border-[#b5b3a8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm font-semibold text-[#19201f]">{asText(row.patient_name)}</strong>
                        <StatusPill value={humanStatus(st)} tone={st === 'DONE' ? 'positive' : row.red_flag ? 'danger' : 'neutral'} />
                      </div>
                      <p className="text-xs text-[#4f5957] mt-1 line-clamp-1">{asText(row.chief_complaint, '未填写主诉')}</p>
                      <div className="flex items-center justify-between mt-1.5 text-[11px] text-[#5f6a68]">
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
        </Panel>

        {/* 中栏：患者全息证据链 */}
        <Panel className="xl:col-span-4 xl:h-full xl:min-h-0 xl:overflow-y-auto">
          {selected ? (
            <div>
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#dbd8cf]">
                <div>
                  <span className="text-[11px] text-[#5f6a68]">患者全息档案</span>
                  <h2 className="text-base font-semibold text-[#19201f]">
                    {asText(selected.patient_name)} · {asText(selected.gender, '未知')} · {selected.age ? `${selected.age} 岁` : '年龄未填'}
                  </h2>
                </div>
                <span className="text-xs px-2 py-1 rounded bg-[#ebe8e1] text-[#4f5957]">{asText(selected.department)}</span>
              </div>

              {asText(selected.allergic_history, '').trim() && (
                <div className="mb-3 p-3 rounded-lg bg-[#fae6e2] border border-[#a02c22]/25 text-[#a02c22] text-xs flex items-start gap-2">
                  <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-semibold">过敏史高危警示</strong>
                    <span>{asText(selected.allergic_history)}（开具处方时将自动触发成分级交叉拦截）</span>
                  </div>
                </div>
              )}

              <div className="mb-4">
                <span className="text-xs font-medium text-[#5f6a68]">既往病史</span>
                <p className="text-sm text-[#19201f] mt-1 p-2.5 rounded-lg bg-[#faf8f3] border border-[#dbd8cf]">
                  {asText(selected.past_history, '患者未登记既往慢病史')}
                </p>
              </div>

              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#5f6a68]">预问诊结构化事实链 ({factRows.length})</span>
                  {Boolean(selected.present_illness_draft) && !isLocked && (
                    <button
                      type="button"
                      className="text-xs text-[#1c5f66] font-medium inline-flex items-center gap-1 hover:underline"
                      onClick={() => setPresentIllness(asText(selected.present_illness_draft, ''))}
                    >
                      <Sparkles size={12} />填入现病史草稿
                    </button>
                  )}
                </div>
                {factRows.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {factRows.map((f, i) => {
                      const isNeg = asText(f.polarity) === 'NEGATIVE'
                      return (
                        <span
                          key={i}
                          className={`text-xs px-2.5 py-1 rounded-md border ${
                            isNeg
                              ? 'bg-[#e0eee5]/60 border-[#276b45]/20 text-[#276b45]'
                              : 'bg-[#fffdfa] border-[#dbd8cf] text-[#19201f]'
                          }`}
                        >
                          {isNeg ? '阴性：' : ''}{asText(f.normalized_value || f.fact_value)}
                        </span>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#5f6a68]">暂无结构化预问诊事实。</p>
                )}
              </div>

              <div>
                <span className="text-xs font-medium text-[#5f6a68]">智能分诊依据</span>
                <p className="text-xs text-[#4f5957] mt-1 leading-relaxed p-2.5 rounded-lg bg-[#faf8f3] border border-[#dbd8cf]">
                  {asText(selected.reason, '无分诊说明')}
                </p>
              </div>
            </div>
          ) : (
            <EmptyState icon={<FileText size={18} />} title="未选择患者" description="请从左侧待诊队列中点击一位患者查看完整证据链。" />
          )}
        </Panel>

        {/* 右栏：临床操作台（病历 / 检查 / 处方 / 接管任务） */}
        <Panel className="xl:col-span-5 xl:h-full xl:min-h-0 xl:overflow-y-auto">
          <div className="flex flex-wrap gap-1.5 pb-3 mb-4 border-b border-[#dbd8cf]">
            {[
              { id: 'record', label: '结构化病历', icon: ClipboardList },
              { id: 'exam', label: '开立检查', icon: TestTube },
              { id: 'rx', label: '药品处方', icon: Pill },
              { id: 'tasks', label: `临床接管 (${taskRows.length})`, icon: AlertTriangle }
            ].map(tab => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => { setActiveTab(tab.id as typeof activeTab); setActionNotice('') }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    active ? 'bg-[#1c5f66] text-white' : 'bg-[#faf8f3] text-[#4f5957] hover:bg-[#ebe8e1]'
                  }`}
                >
                  <Icon size={14} />
                  {tab.label}
                </button>
              )
            })}
          </div>

          {actionNotice && (
            <div className="mb-3 p-2.5 rounded-lg bg-[#e0eee5] text-[#276b45] text-xs flex items-center gap-2">
              <Check size={14} />
              {actionNotice}
            </div>
          )}

          {activeTab === 'tasks' && (
            <div className="flex flex-col gap-3">
              {taskRows.length ? taskRows.map(task => (
                <div key={String(task.task_id)} className="p-3 rounded-xl border border-[#dbd8cf] bg-[#faf8f3]">
                  <div className="flex items-center justify-between">
                    <strong className="text-sm text-[#19201f]">{asText(task.patient_name)} · {asText(task.title)}</strong>
                    <StatusPill value={asBoolean(task.red_flag) ? '危急优先' : '待复核'} tone={asBoolean(task.red_flag) ? 'danger' : 'warning'} />
                  </div>
                  <p className="text-xs text-[#4f5957] mt-1">{asText(task.reason || task.detail)}</p>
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
            <div className="flex flex-col gap-3">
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
            </div>
          )}

          {activeTab === 'exam' && selected && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-3 gap-2">
                <input
                  className="col-span-2 px-3 py-2 text-xs rounded-lg border border-[#dbd8cf] bg-[#fffdfa]"
                  placeholder="检查项目（如：血常规、胸部CT、心电图）"
                  value={examName}
                  onChange={e => setExamName(e.target.value)}
                />
                <input
                  className="px-3 py-2 text-xs rounded-lg border border-[#dbd8cf] bg-[#fffdfa]"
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
              <div className="border-t border-[#dbd8cf] pt-3">
                <h3 className="text-xs font-semibold text-[#5f6a68] mb-2">已开立检查 ({asRows(examsQuery.data).length})</h3>
                <div className="flex flex-col gap-2">
                  {asRows(examsQuery.data).map(ex => (
                    <div key={String(ex.id)} className="p-2.5 rounded-lg border border-[#dbd8cf] bg-[#faf8f3] flex items-center justify-between text-xs">
                      <div>
                        <strong className="text-[#19201f]">{asText(ex.item_name)}</strong>
                        <span className="block text-[#5f6a68]">{asText(ex.result_text, '等待检查结果')}</span>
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
                <Search size={14} className="absolute left-2.5 top-2.5 text-[#5f6a68]" />
                <input
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#dbd8cf] bg-[#fffdfa]"
                  placeholder="搜索药品目录（如：阿莫西林、布洛芬、奥美拉唑）"
                  value={drugQuery}
                  onChange={e => setDrugQuery(e.target.value)}
                />
              </div>
              {drugRows.length > 0 && (
                <div className="max-h-36 overflow-y-auto border border-[#dbd8cf] rounded-lg divide-y divide-[#dbd8cf] bg-[#fffdfa]">
                  {drugRows.map(drug => (
                    <button
                      key={String(drug.code)}
                      type="button"
                      onClick={() => setSelectedDrug(drug)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-[#dfeef0]/40 ${
                        selectedDrug?.code === drug.code ? 'bg-[#dfeef0]' : ''
                      }`}
                    >
                      <span>
                        <strong className="text-[#19201f]">{asText(drug.name)}</strong>
                        <span className="text-[#5f6a68] ml-2">({asText(drug.ingredient)} · {asText(drug.spec)})</span>
                      </span>
                      <span className="font-medium text-[#1c5f66]">¥{asText(drug.price)}</span>
                    </button>
                  ))}
                </div>
              )}
              {selectedDrug && (
                <div className="p-3 rounded-lg bg-[#dfeef0]/40 border border-[#1c5f66]/20 text-xs">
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
              <div className="border-t border-[#dbd8cf] pt-3">
                <h3 className="text-xs font-semibold text-[#5f6a68] mb-2">已开立处方 ({asRows(rxQuery.data).length})</h3>
                <div className="flex flex-col gap-2">
                  {asRows(rxQuery.data).map(rx => (
                    <div key={String(rx.id)} className="p-2.5 rounded-lg border border-[#dbd8cf] bg-[#faf8f3] text-xs">
                      <div className="flex items-center justify-between">
                        <strong>处方 #{String(rx.id)} · ¥{asText(rx.total_amount)}</strong>
                        <StatusPill value={humanStatus(rx.status)} tone={rx.status === 'DISPENSED' ? 'positive' : 'neutral'} />
                      </div>
                      <span className="block text-[#5f6a68] mt-1">
                        {asRows(rx.items).map(i => `${asText(i.drug_name)} ${asText(i.dosage)} ${asText(i.frequency)}`).join('；')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  )
}
