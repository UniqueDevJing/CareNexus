import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../components/ui/sheet'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Calendar, Check, ClipboardCheck, Clock3, FileClock, FileText, Filter, PackageCheck, RefreshCw, Search, UserRound, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { asBoolean, asNumber, asRows, asText, dateText, humanStatus, parseServerTime, periodText, registrationStatus, type Row } from '../lib/types'
import { useNow } from '../lib/useNow'
import { EmptyState, KeyValue, PageHeader, Panel, ProcessingNotice, QueryState, SectionHeading, StatusPill } from '../components/Primitives'

type QueueMode = 'frontdesk' | 'triage' | 'doctor'

const configs: Record<QueueMode, { title: string; queueTitle: string; description: string; boundary: string; source: string }> = {
  frontdesk: {
    title: '预约队列',
    queueTitle: '预约申请',
    description: '处理预约状态、号源与到诊相关事务。',
    boundary: '服务台只处理预约与号源状态，不做临床判断。',
    source: '预约服务台'
  },
  triage: {
    title: '复核队列',
    queueTitle: '待复核事件',
    description: '优先核对风险信号、缺失事实和人工接管边界。',
    boundary: '风险提示和建议路径必须由护士或医生复核后才会进入下一步。',
    source: '风险分流服务'
  },
  doctor: {
    title: '接诊队列',
    queueTitle: '今日待诊',
    description: '基于分诊事实完成接诊记录，不替 Agent 下诊断结论。',
    boundary: '医生负责最终临床判断、备注与完成接诊。',
    source: '门诊接诊服务'
  }
}

const closedRegistrationStatuses = ['DONE', 'CANCEL', 'CANCELLED', 'EXPIRED']

function hasValue(value: unknown) {
  return asText(value, '').trim().length > 0
}

function queueKey(row: Row) {
  return String(row.registration_id || row.suggestion_id || row.id)
}

function waitText(row: Row, now: number) {
  const explicit = row.waiting_minutes ?? row.wait_minutes
  const mins = hasValue(explicit) ? asNumber(explicit, 0) : (() => {
    const timestamp = parseServerTime(row.create_time ?? row.created_at)
    return Number.isNaN(timestamp) ? -1 : Math.max(0, Math.floor((now - timestamp) / 60000))
  })()
  if (mins < 0) return '等待时间未提供'
  if (mins < 60) return `等待 ${mins} 分钟`
  if (mins < 1440) return `等待 ${Math.floor(mins / 60)} 小时 ${mins % 60} 分钟`
  return `历史待办（${Math.floor(mins / 1440)} 天前）`
}

function completeness(row: Row, mode: QueueMode) {
  const fields = mode === 'frontdesk'
    ? [row.patient_name, row.department_name, row.doctor_name, row.work_date, row.period]
    : mode === 'triage'
      ? [row.patient_name, row.last_user_message, row.reason, row.department_name || row.department]
      : [row.patient_name, row.chief_complaint, row.present_illness, row.past_history, row.allergic_history]
  const complete = fields.filter(hasValue).length
  return { value: `${complete}/${fields.length}`, complete: complete === fields.length }
}

function roleRisk(row: Row, mode: QueueMode) {
  if (mode === 'triage') return row.red_flag ? '风险优先' : '常规'
  return row.red_flag ? '风险标记' : '常规'
}

function interventionText(row: Row, mode: QueueMode) {
  const status = mode === 'triage' ? String(row.status) : registrationStatus(row)
  if (mode === 'frontdesk') return closedRegistrationStatuses.includes(status) ? '已处理' : '服务台处理'
  if (mode === 'doctor') return row.red_flag ? '优先人工判断' : '等待医生判断'
  if (row.red_flag) return '需立即人工介入'
  return humanStatus(row.status) === '等待补充' ? '等待患者补充' : '需护士复核'
}

function statusTone(row: Row): 'neutral' | 'positive' | 'warning' | 'danger' {
  if (row.red_flag) return 'danger'
  const status = String(row.work_date ? registrationStatus(row) : row.status)
  if (status === 'DONE' || status === 'CONFIRMED') return 'positive'
  if (status === 'NEED_MORE_INFO' || status === 'EXPIRED') return 'warning'
  return 'neutral'
}

function actionErrorText(error: unknown) {
  if (!error) return ''
  return error instanceof Error ? error.message : '业务动作未完成，请检查网络后重试。'
}

function frontdeskAppointmentStatus(row: Row) {
  const regState = registrationStatus(row)
  const checkedIn = ['CHECKED_IN', 'WAITING_DOCTOR'].includes(asText(row.episode_status, ''))
  if (regState === 'AWAITING_PAYMENT') return '已锁号（待支付）'
  if (regState === 'PAID') return checkedIn ? '已签到（候诊中）' : '已预约（待签到）'
  if (regState === 'DONE') return '已接诊完成'
  return humanStatus(regState)
}

export function QueueWorkspace({ mode }: { mode: QueueMode }) {
  const config = configs[mode]
  const client = useQueryClient()
  const now = useNow(60000)
  const [params, setParams] = useSearchParams()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [treatment, setTreatment] = useState('')
  const [examName, setExamName] = useState('')
  const [examFee, setExamFee] = useState('')
  const [drugName, setDrugName] = useState('')
  const [drugDosage, setDrugDosage] = useState('')
  const [drugFrequency, setDrugFrequency] = useState('')
  const [drugDays, setDrugDays] = useState('')
  const [drugQuantity, setDrugQuantity] = useState('')
  const [drugUnitPrice, setDrugUnitPrice] = useState('')
  const [reviewQuestion, setReviewQuestion] = useState('')
  const [reviewNote, setReviewNote] = useState('')
  const [triageNotice, setTriageNotice] = useState('')
  const [overrideDeptId, setOverrideDeptId] = useState('')
  const [overrideDoctorId, setOverrideDoctorId] = useState('')
  const [examResultDraft, setExamResultDraft] = useState<Record<string, string>>({})
  const [workspaceTab, setWorkspaceTab] = useState<'queue' | 'schedule' | 'pharmacy' | 'exams' | 'tasks'>('queue')
  const [scheduleDept, setScheduleDept] = useState('')
  const [scheduleSearch, setScheduleSearch] = useState('')
  const [editingCell, setEditingCell] = useState<{ id: number; totalNum: string; status: number } | null>(null)
  const [newShiftDocId, setNewShiftDocId] = useState('')
  const [newShiftDate, setNewShiftDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [newShiftPeriod, setNewShiftPeriod] = useState<'AM' | 'PM'>('AM')
  const [newShiftQuota, setNewShiftQuota] = useState('20')
  const [rescheduleTargetId, setRescheduleTargetId] = useState('')
  useEffect(() => { setWorkspaceTab('queue') }, [mode])
  const search = params.get('q') || ''
  const filter = params.get('status') || '全部'
  const requests = useQuery({ queryKey: [mode, 'queue'], queryFn: () => mode === 'frontdesk' ? api.get<Row[]>('/frontdesk/requests') : mode === 'triage' ? api.get<Row[]>('/triage/inbox') : api.get<Row[]>('/doctor/registrations'), refetchInterval: 20000, refetchIntervalInBackground: false })
  const schedule = useQuery({ queryKey: ['frontdesk-schedule'], enabled: mode === 'frontdesk', queryFn: () => api.get<Row[]>('/frontdesk/schedule') })
  const frontdeskDoctors = useQuery({ queryKey: ['frontdesk-doctors'], enabled: mode === 'frontdesk' && workspaceTab === 'schedule', queryFn: () => api.get<Row[]>('/frontdesk/doctors') })
  const schedulePolicy = useQuery({ queryKey: ['frontdesk-schedule-policy'], enabled: mode === 'frontdesk', queryFn: () => api.get<Row>('/frontdesk/schedule/policy') })
  const scheduleLoad = useQuery({ queryKey: ['frontdesk-schedule-load'], enabled: mode === 'frontdesk' && workspaceTab === 'schedule', queryFn: () => api.get<Row[]>('/frontdesk/schedule/load') })
  const addFrontdeskQuota = useMutation({
    mutationFn: (scheduleId: number) => api.post('/frontdesk/schedule/add-quota', undefined, { scheduleId, delta: 5 }),
    onSuccess: () => {
      toast.success('已开启 +5 弹性加号，并顺位唤醒候补队列')
      client.invalidateQueries({ queryKey: ['frontdesk-schedule'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule-load'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule-policy'] })
    },
    onError: err => toast.error(actionErrorText(err))
  })
  const updateFrontdeskSchedule = useMutation({
    mutationFn: (payload: { scheduleId: number; totalNum: number; status: number }) =>
      api.post('/frontdesk/schedule/update', payload),
    onSuccess: () => {
      toast.success('排班号源与状态已更新')
      setEditingCell(null)
      client.invalidateQueries({ queryKey: ['frontdesk-schedule'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule-load'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule-policy'] })
    },
    onError: err => toast.error(actionErrorText(err))
  })
  const createFrontdeskSchedule = useMutation({
    mutationFn: () => api.post('/frontdesk/schedule/create', {
      doctorId: Number(newShiftDocId),
      workDate: newShiftDate,
      period: newShiftPeriod,
      totalNum: Number(newShiftQuota || 20)
    }),
    onSuccess: () => {
      toast.success('临时排班已创建')
      client.invalidateQueries({ queryKey: ['frontdesk-schedule'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule-load'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule-policy'] })
    },
    onError: err => toast.error(actionErrorText(err))
  })
  const rescheduleRegistration = useMutation({
    mutationFn: () => api.post('/frontdesk/registration/reschedule', undefined, {
      registrationId: selected?.registration_id,
      targetScheduleId: Number(rescheduleTargetId)
    }),
    onSuccess: () => {
      toast.success('改约成功，已释放原号源并锁定新时段')
      setRescheduleTargetId('')
      clearSelection()
      client.invalidateQueries({ queryKey: ['frontdesk', 'queue'] })
      client.invalidateQueries({ queryKey: ['frontdesk-schedule'] })
    },
    onError: err => toast.error(actionErrorText(err))
  })
  const agentTasks = useQuery({ queryKey: ['doctor-agent-tasks'], enabled: mode === 'doctor', queryFn: () => api.get<Row[]>('/doctor/agent-tasks') })
  const pharmacy = useQuery({ queryKey: ['nurse-pharmacy-queue'], enabled: mode === 'triage', queryFn: () => api.get<Row[]>('/nurse/pharmacy/queue') })
  const examQueue = useQuery({ queryKey: ['nurse-exam-queue'], enabled: mode === 'triage', queryFn: () => api.get<Row[]>('/nurse/exam-orders/queue') })
  const sourceRows = asRows(requests.data)
  // 详情面板永远读取队列里的最新行，避免保存病历后仍持有缺少 record_id 的旧快照。
  const selected = useMemo(() => sourceRows.find(row => queueKey(row) === selectedKey) || null, [sourceRows, selectedKey])
  const filteredRows = useMemo(() => sourceRows.filter(row => {
    const haystack = [row.patient_name, row.department_name, row.department, row.doctor_name, row.queue_code, row.chief_complaint, row.last_user_message].map(value => asText(value, '')).join(' ').toLowerCase()
    const matchesSearch = !search || haystack.includes(search.toLowerCase())
    const status = mode === 'triage' ? String(row.status) : registrationStatus(row)
    const matchesFilter = filter === '全部'
      || (mode === 'triage'
        ? (filter === '风险优先' ? asBoolean(row.red_flag) : humanStatus(status) === filter)
        : humanStatus(status) === filter)
    return matchesSearch && matchesFilter
  }), [sourceRows, search, filter, mode])

  const triageDepts = useQuery({ queryKey: ['triage', 'departments'], enabled: mode === 'triage', queryFn: () => api.get<Row[]>('/triage/departments') })
  const triageDoctors = useQuery({ queryKey: ['triage', 'doctors'], enabled: mode === 'triage', queryFn: () => api.get<Row[]>('/triage/doctors') })
  const clearSelection = () => { setSelectedKey(null); setRescheduleTargetId(''); setOverrideDeptId(''); setOverrideDoctorId(''); setReviewQuestion(''); setReviewNote(''); setExamName(''); setExamFee(''); setDrugName(''); setDrugDosage(''); setDrugFrequency(''); setDrugDays(''); setDrugQuantity(''); setDrugUnitPrice('') }
  const triageResolve = useMutation({
    mutationFn: (action: string) => {
      const effectiveAction = action === 'REJECT' && asBoolean(selected?.red_flag) ? 'ESCALATE' : action
      const payload: Record<string, unknown> = {
        suggestionId: selected?.suggestion_id,
        action: effectiveAction,
        note: action === 'REQUEST_INFO' ? reviewQuestion.trim() : reviewNote.trim()
      }
      if (effectiveAction === 'CONFIRM' && overrideDeptId) payload.departmentId = Number(overrideDeptId)
      if (effectiveAction === 'CONFIRM' && overrideDoctorId) payload.doctorId = Number(overrideDoctorId)
      return api.post<Row>('/triage/resolve', payload)
    },
    onSuccess: result => { const status = String(result.status || ''); const msg = status === 'NEED_MORE_INFO' ? '已向患者发送补充问题；患者回复后会重新进入复核队列。' : status === 'CONFIRMED' ? '已确认分流；患者端将显示可用号源。' : '已转人工医生；当前事件不会进入普通预约。'; setTriageNotice(msg); toast.success(msg); clearSelection(); client.invalidateQueries({ queryKey: ['triage', 'queue'] }) },
    onError: err => toast.error(actionErrorText(err))
  })
  const checkInRegistration = useMutation({ mutationFn: () => api.post<Row>('/frontdesk/registration/check-in', undefined, { registrationId: selected?.registration_id }), onSuccess: () => { toast.success('已为患者办理到院签到'); clearSelection(); client.invalidateQueries({ queryKey: ['frontdesk', 'queue'] }) }, onError: err => toast.error(actionErrorText(err)) })
  const cancelRegistration = useMutation({ mutationFn: () => api.post<Row>('/frontdesk/registration/cancel', undefined, { registrationId: selected?.registration_id }), onSuccess: () => { toast.success('已取消预约并释放号源'); clearSelection(); client.invalidateQueries({ queryKey: ['frontdesk', 'queue'] }) }, onError: err => toast.error(actionErrorText(err)) })
  const saveRecord = useMutation({ mutationFn: () => api.post<Row>('/doctor/record/save', { id: selected?.record_id, registration_id: selected?.registration_id, patient_id: selected?.patient_id, chief_complaint: selected?.chief_complaint || '', present_illness: selected?.present_illness || '', diagnosis: note, treatment, past_history: selected?.past_history || '', allergy_history: selected?.allergic_history || '' }), onSuccess: () => { client.invalidateQueries({ queryKey: ['doctor', 'queue'] }) } })
  const finishVisit = useMutation({ mutationFn: () => api.post<void>('/doctor/registration/done', undefined, { registrationId: selected?.registration_id }), onSuccess: () => { clearSelection(); client.invalidateQueries({ queryKey: ['doctor', 'queue'] }) } })
  const createExam = useMutation({ mutationFn: () => api.post<Row>('/doctor/exam-orders', { registrationId: selected?.registration_id, patientId: selected?.patient_id, itemName: examName.trim(), fee: examFee }), onSuccess: () => { setExamName(''); setExamFee(''); client.invalidateQueries({ queryKey: ['doctor', 'queue'] }) } })
  const createPrescription = useMutation({ mutationFn: () => api.post<Row>('/doctor/prescriptions', { registrationId: selected?.registration_id, patientId: selected?.patient_id, items: [{ drugName: drugName.trim(), dosage: drugDosage.trim(), frequency: drugFrequency.trim(), days: Number(drugDays), quantity: Number(drugQuantity), unitPrice: drugUnitPrice }] }), onSuccess: () => { setDrugName(''); setDrugDosage(''); setDrugFrequency(''); setDrugDays(''); setDrugQuantity(''); setDrugUnitPrice(''); client.invalidateQueries({ queryKey: ['doctor', 'queue'] }) } })
  const dispense = useMutation({ mutationFn: (prescriptionId: number) => api.post<Row>('/nurse/pharmacy/dispense', undefined, { prescriptionId }), onSuccess: () => pharmacy.refetch() })
  const recordExamResult = useMutation({ mutationFn: (examId: number) => api.post<Row>('/nurse/exam-orders/result', { examId, result: (examResultDraft[String(examId)] || '').trim() }), onSuccess: (_result, examId) => { setExamResultDraft(previous => { const next = { ...previous }; delete next[String(examId)]; return next }); client.invalidateQueries({ queryKey: ['nurse-exam-queue'] }) } })
  const busy = triageResolve.isPending || checkInRegistration.isPending || cancelRegistration.isPending || rescheduleRegistration.isPending || saveRecord.isPending || finishVisit.isPending || createExam.isPending || createPrescription.isPending
  const actionError = triageResolve.error || checkInRegistration.error || cancelRegistration.error || rescheduleRegistration.error || saveRecord.error || finishVisit.error || createExam.error || createPrescription.error
  const filterOptions = mode === 'triage' ? ['全部', '风险优先', '待复核', '等待补充'] : mode === 'doctor' ? ['全部', '待支付', '已支付', '已过期', '已完成'] : ['全部', '待支付', '已支付', '已过期', '已完成', '已取消']

  const updateParam = (key: string, value: string, fallback = '') => {
    const next = new URLSearchParams(params)
    if (value && value !== fallback) next.set(key, value)
    else next.delete(key)
    setParams(next)
  }

  const scheduleRows = asRows(schedule.data)
  const scheduleDepts = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of scheduleRows) {
      const name = asText(r.department_name, '')
      if (name) map.set(name, name)
    }
    return [...map.keys()]
  }, [scheduleRows])
  const scheduleDates = useMemo(() => [...new Set(scheduleRows.map(r => asText(r.work_date, '')).filter(Boolean))].sort().slice(0, 7), [scheduleRows])
  const scheduleDoctors = useMemo(() => {
    const map = new Map<string, { doctor_id: string; doctor_name: string; title: string; department_name: string; slots: Record<string, { am?: Row; pm?: Row }> }>()
    for (const r of scheduleRows) {
      const dept = asText(r.department_name, '')
      const docName = asText(r.doctor_name, '')
      if (scheduleDept && dept !== scheduleDept) continue
      if (scheduleSearch && !`${docName} ${dept}`.toLowerCase().includes(scheduleSearch.toLowerCase())) continue
      const key = `${r.doctor_id}-${dept}`
      if (!map.has(key)) map.set(key, { doctor_id: String(r.doctor_id), doctor_name: docName, title: asText(r.title, '医师'), department_name: dept, slots: {} })
      const entry = map.get(key)!
      const d = asText(r.work_date, '')
      if (!entry.slots[d]) entry.slots[d] = {}
      if (String(r.period).toUpperCase() === 'AM') entry.slots[d].am = r
      else entry.slots[d].pm = r
    }
    return [...map.values()]
  }, [scheduleRows, scheduleDept, scheduleSearch])

  return <div className="page-stack">
    <PageHeader eyebrow="" title={config.title} description={config.description} actions={<button type="button" className="button button--quiet" onClick={() => requests.refetch()} disabled={requests.isFetching} aria-busy={requests.isFetching}><RefreshCw size={15} />{requests.isFetching ? '刷新中' : '刷新队列'}</button>} />
    <div className="queue-context-strip"><strong>{filteredRows.length} 条当前记录</strong><span>数据来源：{config.source}</span><span>操作边界：{config.boundary}</span></div>
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <button type="button" className={`button ${workspaceTab === 'queue' ? 'button--primary' : 'button--quiet'}`} onClick={() => setWorkspaceTab('queue')}>
        {config.queueTitle} ({sourceRows.length})
      </button>
      {mode === 'frontdesk' && (
        <button type="button" className={`button ${workspaceTab === 'schedule' ? 'button--primary' : 'button--quiet'}`} onClick={() => setWorkspaceTab('schedule')}>
          <Calendar size={15} />科室医生排班表 ({scheduleDoctors.length || scheduleRows.length})
        </button>
      )}
      {mode === 'triage' && (
        <>
          <button type="button" className={`button ${workspaceTab === 'pharmacy' ? 'button--primary' : 'button--quiet'}`} onClick={() => setWorkspaceTab('pharmacy')}>
            <PackageCheck size={15} />待发药处方 ({asRows(pharmacy.data).length})
          </button>
          <button type="button" className={`button ${workspaceTab === 'exams' ? 'button--primary' : 'button--quiet'}`} onClick={() => setWorkspaceTab('exams')}>
            <FileText size={15} />待回填检查 ({asRows(examQueue.data).length})
          </button>
        </>
      )}
      {mode === 'doctor' && (
        <button type="button" className={`button ${workspaceTab === 'tasks' ? 'button--primary' : 'button--quiet'}`} onClick={() => setWorkspaceTab('tasks')}>
          Agent 交接 ({asRows(agentTasks.data).length})
        </button>
      )}
    </div>
    {mode === 'triage' && triageNotice && <div className="notice notice--success" role="status"><Check size={16} /><span>{triageNotice}</span><button type="button" className="button button--quiet" onClick={() => setTriageNotice('')}>知道了</button></div>}
    {workspaceTab === 'queue' && <div className="space-y-4">
      <Panel className="queue-panel">
        <SectionHeading eyebrow="工作队列" title={config.queueTitle} meta={<span>{sourceRows.length} 条原始记录</span>} />
        <div className="queue-tools">
          <label className="search-box"><Search size={16} /><input value={search} onChange={event => updateParam('q', event.target.value)} placeholder="搜索患者、科室或医生" aria-label="搜索队列" /></label>
          <div className="filter-group" aria-label="队列筛选"><Filter size={15} />{filterOptions.map(option => <button type="button" className={filter === option ? 'is-active' : ''} aria-pressed={filter === option} key={option} onClick={() => updateParam('status', option, '全部')}>{option}</button>)}</div>
        </div>
        <QueryState query={requests} onRetry={() => requests.refetch()}>
          {filteredRows.length ? <div className="queue-list">{filteredRows.map(row => {
            const info = completeness(row, mode)
            const risk = roleRisk(row, mode)
            const key = queueKey(row)
            return <button type="button" aria-pressed={selectedKey === key} className={`queue-item ${selectedKey === key ? 'is-selected' : ''} ${row.red_flag ? 'is-risk' : ''}`} key={key} onClick={() => { setSelectedKey(key); setNote(asText(row.diagnosis, '')); setTreatment(asText(row.treatment, '')); setReviewQuestion(''); setReviewNote(''); setExamName(''); setExamFee(''); setDrugName(''); setDrugDosage(''); setDrugFrequency(''); setDrugDays(''); setDrugQuantity(''); setDrugUnitPrice('') }}>
              <span className={`priority-mark ${row.red_flag ? 'priority-mark--danger' : ''}`} aria-hidden="true" />
              <span className="queue-item-content">
                <span className="queue-item-head"><strong>{asText(row.patient_name, '未命名患者')}</strong><StatusPill value={risk} tone={row.red_flag ? 'danger' : 'neutral'} /></span>
                <small className="queue-item-subline">{asText(row.department_name || row.department, '待匹配科室')} · {mode === 'triage' ? asText(row.queue_code, '无编号') : `${dateText(row.work_date)} ${periodText(row.period)}`}</small>
                <span className="queue-scan-grid">
                  <span><small>等待</small><strong>{waitText(row, now)}</strong></span>
                  <span><small>信息完整度</small><strong className={info.complete ? 'is-complete' : 'is-incomplete'}>{info.value}</strong></span>
                  <span><small>人工边界</small><strong>{interventionText(row, mode)}</strong></span>
                </span>
              </span>
              <span className="queue-item-state"><StatusPill value={mode === 'frontdesk' ? frontdeskAppointmentStatus(row) : humanStatus(row.status)} tone={statusTone(row)} /><small>{asText(row.doctor_name, mode === 'frontdesk' ? '号源已匹配' : '未匹配医生')}</small></span>
            </button>
          })}</div> : <EmptyState icon={<ClipboardCheck size={20} />} title="当前没有匹配记录" description={search || filter !== '全部' ? '可以清除搜索或筛选条件后重试。' : '接口当前没有返回可处理的业务事件。'} />}
        </QueryState>
      </Panel>

      <Sheet open={Boolean(selected)} onOpenChange={open => { if (!open) clearSelection() }}>
        <SheetContent className="p-0 flex flex-col">
          {selected && (
            <>
              <SheetHeader>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0B5D66]">
                  {mode === 'triage' ? '复核详情' : mode === 'doctor' ? '接诊记录' : '挂号详情'}
                </span>
                <SheetTitle>{asText(selected.patient_name, '未命名患者')}</SheetTitle>
                <SheetDescription>
                  {asText(selected.queue_code || selected.registration_id, '无编号')} · {asText(selected.department_name || selected.department, '待匹配科室')}
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto">
                <Detail mode={mode} selected={selected} now={now} note={note} setNote={setNote} reviewQuestion={reviewQuestion} setReviewQuestion={setReviewQuestion} reviewNote={reviewNote} setReviewNote={setReviewNote} treatment={treatment} setTreatment={setTreatment} examName={examName} setExamName={setExamName} examFee={examFee} setExamFee={setExamFee} drugName={drugName} setDrugName={setDrugName} drugDosage={drugDosage} setDrugDosage={setDrugDosage} drugFrequency={drugFrequency} setDrugFrequency={setDrugFrequency} drugDays={drugDays} setDrugDays={setDrugDays} drugQuantity={drugQuantity} setDrugQuantity={setDrugQuantity} drugUnitPrice={drugUnitPrice} setDrugUnitPrice={setDrugUnitPrice} triageDepts={asRows(triageDepts.data)} triageDoctors={asRows(triageDoctors.data)} overrideDeptId={overrideDeptId} setOverrideDeptId={v => { setOverrideDeptId(v); setOverrideDoctorId('') }} overrideDoctorId={overrideDoctorId} setOverrideDoctorId={setOverrideDoctorId} scheduleRows={scheduleRows} rescheduleTargetId={rescheduleTargetId} setRescheduleTargetId={setRescheduleTargetId} onReschedule={() => rescheduleRegistration.mutate()} busy={busy} actionError={actionError} onClose={clearSelection} onTriage={action => triageResolve.mutate(action)} onCheckIn={() => checkInRegistration.mutate()} onCancel={() => cancelRegistration.mutate()} onSave={() => saveRecord.mutate()} onFinish={() => finishVisit.mutate()} onCreateExam={() => createExam.mutate()} onCreatePrescription={() => createPrescription.mutate()} />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>}
    {mode === 'frontdesk' && workspaceTab === 'schedule' && (
      <div className="space-y-4">
        <Panel>
          <SectionHeading eyebrow="排班设计安排逻辑" title="门诊排班与号源调度规则" meta="实时读取服务端排班策略（ScheduleAvailabilityPolicy & Initializer）。" />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 px-6 pb-4">
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <div className="text-xs text-[var(--subtle)]">滚动排班窗口</div>
              <div className="text-base font-semibold text-[var(--text)] mt-0.5">未来 {asText(schedulePolicy.data?.windowDays, '7')} 天（AM/PM）</div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <div className="text-xs text-[var(--subtle)]">当日截单门禁</div>
              <div className="text-base font-semibold text-[var(--text)] mt-0.5">上午 {asText(schedulePolicy.data?.amCutoff, '12:00')} · 下午 {asText(schedulePolicy.data?.pmCutoff, '18:00')}</div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <div className="text-xs text-[var(--subtle)]">单时段标准号源</div>
              <div className="text-base font-semibold text-[var(--text)] mt-0.5">{asText(schedulePolicy.data?.defaultQuota, '20')} 号 / 医生 / 时段</div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <div className="text-xs text-[var(--subtle)]">防超卖与同科兜底</div>
              <div className="text-base font-semibold text-[var(--text)] mt-0.5">FOR UPDATE 锁 · 自动补班</div>
            </div>
          </div>
          {Array.isArray(schedulePolicy.data?.rules) && (
            <ul className="px-6 pb-4 space-y-1.5 text-xs text-[var(--muted)] list-disc list-inside">
              {(schedulePolicy.data.rules as string[]).map((rule, idx) => <li key={idx}>{rule}</li>)}
            </ul>
          )}
          {asRows(scheduleLoad.data).length > 0 && (
            <div className="px-6 pb-5">
              <div className="text-xs font-semibold text-[var(--text)] mb-2">全院科室近 7 日供需负荷与候补积压</div>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {asRows(scheduleLoad.data).slice(0, 12).map(dept => {
                  const total = asNumber(dept.total_quota, 0)
                  const booked = asNumber(dept.booked_count, 0)
                  const waitCnt = asNumber(dept.waitlist_count, 0)
                  const pct = total > 0 ? Math.round((booked / total) * 100) : 0
                  return (
                    <div key={String(dept.department_id)} className={`p-2.5 rounded-lg border text-xs ${waitCnt > 0 || pct >= 80 ? 'border-[#d97706]/40 bg-[#fffbeb]' : 'border-[var(--line)] bg-white'}`}>
                      <div className="font-semibold text-[var(--text)] truncate">{asText(dept.department_name)}</div>
                      <div className="text-[11px] text-[var(--subtle)] mt-0.5 tabular-nums">已约 {booked} / 余 {asText(dept.remain_quota, String(Math.max(0, total - booked)))}（共 {total}）</div>
                      <div className={`text-[11px] mt-0.5 tabular-nums ${waitCnt > 0 ? 'text-[#b45309] font-medium' : 'text-[var(--subtle)]'}`}>饱和度 {pct}% · 候补 {waitCnt} 人</div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </Panel>
        <Panel>
          <SectionHeading eyebrow="科室医生排班矩阵" title="科室医生 7 日排班表" meta={`覆盖 ${scheduleDepts.length} 个科室 · ${scheduleDoctors.length} 位出诊医生`} />
          <div className="flex flex-wrap items-center gap-3 px-6 pb-3">
            <select className="px-3 py-2 text-xs rounded-lg border border-[var(--line)] bg-white" value={scheduleDept} onChange={e => setScheduleDept(e.target.value)} aria-label="筛选排班科室">
              <option value="">全部科室 ({scheduleDepts.length})</option>
              {scheduleDepts.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
            <label className="search-box max-w-xs">
              <Search size={15} />
              <input value={scheduleSearch} onChange={e => setScheduleSearch(e.target.value)} placeholder="搜索医生姓名或科室" />
            </label>
          </div>
          <div className="mx-6 mb-4 p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] flex flex-wrap items-center gap-2 text-xs">
            <strong className="text-[var(--text)]">新增临时排班：</strong>
            <select className="px-2.5 py-1.5 rounded border border-[var(--line)] bg-white" value={newShiftDocId} onChange={e => setNewShiftDocId(e.target.value)}>
              <option value="">选择医生</option>
              {asRows(frontdeskDoctors.data).map(d => <option key={String(d.id)} value={String(d.id)}>{asText(d.department_name)} · {asText(d.name)}</option>)}
            </select>
            <input type="date" className="px-2.5 py-1.5 rounded border border-[var(--line)] bg-white" value={newShiftDate} onChange={e => setNewShiftDate(e.target.value)} />
            <select className="px-2.5 py-1.5 rounded border border-[var(--line)] bg-white" value={newShiftPeriod} onChange={e => setNewShiftPeriod(e.target.value as 'AM' | 'PM')}>
              <option value="AM">上午 (08:00-12:00)</option>
              <option value="PM">下午 (13:30-17:30)</option>
            </select>
            <input className="w-20 px-2.5 py-1.5 rounded border border-[var(--line)] bg-white" inputMode="numeric" value={newShiftQuota} onChange={e => setNewShiftQuota(e.target.value)} placeholder="号源数" />
            <button type="button" className="button button--primary" disabled={!newShiftDocId || createFrontdeskSchedule.isPending} onClick={() => createFrontdeskSchedule.mutate()}>
              {createFrontdeskSchedule.isPending ? '创建中…' : '创建排班'}
            </button>
          </div>
          <QueryState query={schedule}>
            {scheduleDoctors.length ? (
              <div className="overflow-x-auto max-h-[460px] overflow-y-auto px-6 pb-6">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[var(--surface-sunk)] z-10 border-b border-[var(--line)]">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold text-[var(--text)] min-w-[140px]">科室 / 医生</th>
                      {scheduleDates.map(d => <th key={d} className="py-2.5 px-2 font-semibold text-[var(--text)] min-w-[116px] tabular-nums">{dateText(d)}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efede6]">
                    {scheduleDoctors.map(doc => (
                      <tr key={`${doc.doctor_id}-${doc.department_name}`} className="hover:bg-[var(--surface-sunk)]/70">
                        <td className="py-2.5 px-3 align-top">
                          <div className="font-semibold text-[var(--text)]">{doc.doctor_name}</div>
                          <div className="text-[11px] text-[var(--subtle)]">{doc.department_name} · {doc.title}</div>
                        </td>
                        {scheduleDates.map(d => {
                          const cell = doc.slots[d]
                          const renderShift = (shift: Row | undefined, label: string, toneBg: string, toneText: string) => {
                            if (!shift) return <div className="text-[11px] text-[#94a3b8]">{label} —</div>
                            const sid = asNumber(shift.schedule_id)
                            const isEditing = editingCell?.id === sid
                            const subSlots = Array.isArray(shift.time_slots) ? shift.time_slots as Row[] : []
                            const suspended = asNumber(shift.status, 1) === 0
                            return (
                              <div className={`p-1.5 rounded ${suspended ? 'bg-[#fef2f1] text-[var(--danger)]' : `${toneBg} ${toneText}`} text-[11px]`}>
                                <div className="flex items-center justify-between gap-1.5 font-medium whitespace-nowrap">
                                  <span>{label} {suspended ? '停诊' : `余${asText(shift.remain_num)}/${asText(shift.total_num, '20')}`}</span>
                                  <span className="flex items-center gap-1.5 shrink-0">
                                    {!suspended && asNumber(shift.total_num) < 35 && (
                                      <button type="button" className="underline whitespace-nowrap" disabled={addFrontdeskQuota.isPending} onClick={() => addFrontdeskQuota.mutate(sid)} title="弹性加号 +5">+5</button>
                                    )}
                                    <button type="button" className="underline whitespace-nowrap" onClick={() => setEditingCell(isEditing ? null : { id: sid, totalNum: asText(shift.total_num, '20'), status: asNumber(shift.status, 1) })}>
                                      {isEditing ? '收起' : '编辑'}
                                    </button>
                                  </span>
                                </div>
                                {!suspended && subSlots.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {subSlots.map(w => (
                                      <span key={String(w.window)} className="text-[11px] px-1 rounded bg-white/70 whitespace-nowrap">
                                        {asText(w.window).slice(0, 5)} 余{asText(w.remain)}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {isEditing && editingCell && (
                                  <div className="mt-1.5 pt-1.5 border-t border-black/10 flex flex-wrap items-center gap-1">
                                    <input className="w-12 px-1 py-0.5 rounded border border-[#cbd5e1] bg-white text-[#0f172a]" inputMode="numeric" value={editingCell.totalNum} onChange={e => setEditingCell({ ...editingCell, totalNum: e.target.value })} />
                                    <button type="button" className="px-1.5 py-0.5 rounded bg-[var(--action)] text-white" disabled={updateFrontdeskSchedule.isPending} onClick={() => updateFrontdeskSchedule.mutate({ scheduleId: sid, totalNum: Number(editingCell.totalNum || 20), status: editingCell.status })}>保存</button>
                                    <button type="button" className="px-1.5 py-0.5 rounded bg-white border border-[#cbd5e1] text-[#0f172a]" disabled={updateFrontdeskSchedule.isPending} onClick={() => updateFrontdeskSchedule.mutate({ scheduleId: sid, totalNum: Number(editingCell.totalNum || 20), status: editingCell.status === 1 ? 0 : 1 })}>
                                      {editingCell.status === 1 ? '停诊' : '恢复'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            )
                          }
                          return (
                            <td key={d} className="py-2 px-2 align-top space-y-1 tabular-nums">
                              {renderShift(cell?.am, '上午', 'bg-[#e9f7f0]', 'text-[var(--success)]')}
                              {renderShift(cell?.pm, '下午', 'bg-[#e5f1f2]', 'text-[var(--action)]')}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState title="暂无匹配排班" description="请切换科室或清空医生搜索条件。" />}
          </QueryState>
        </Panel>
      </div>
    )}
    {mode === 'doctor' && workspaceTab === 'tasks' && <Panel className="secondary-board"><SectionHeading eyebrow="智能体交接" title="Agent 交接任务" meta="任务只提供上下文，不替医生做结论。" /><div className="handoff-list">{asRows(agentTasks.data).slice(0, 12).map(task => <div key={String(task.id || task.task_id)}><span>{asText(task.title, asText(task.task_type))}</span><StatusPill value={humanStatus(task.status)} /></div>)}{!asRows(agentTasks.data).length && <EmptyState title="暂无 Agent 交接任务" description="当前没有需要医生接管的任务。" />}</div></Panel>}
    {mode === 'triage' && workspaceTab === 'pharmacy' && <Panel className="secondary-board"><SectionHeading eyebrow="药房发药" title="待发药处方" meta="只显示已支付且未完成发药的处方。" /><QueryState query={pharmacy} onRetry={() => pharmacy.refetch()}>{asRows(pharmacy.data).length ? <div className="handoff-list">{asRows(pharmacy.data).map(row => <div key={String(row.prescription_id)}><span><strong>{asText(row.patient_name, '未命名患者')}</strong><small>{asText(row.doctor_name, '医生未提供')} · {asText(row.prescription_id)}</small></span><button type="button" className="button button--quiet" disabled={dispense.isPending} onClick={() => dispense.mutate(asNumber(row.prescription_id))}><PackageCheck size={15} />发药</button></div>)}</div> : <EmptyState icon={<PackageCheck size={18} />} title="暂无待发药处方" description="支付完成的处方会自动进入这里。" />}</QueryState></Panel>}
    {mode === 'triage' && workspaceTab === 'exams' && <Panel className="secondary-board"><SectionHeading eyebrow="检查回填" title="待回填检查结果" meta="只包含已支付且仍可录入结果的检查单。" /><QueryState query={examQueue} onRetry={() => examQueue.refetch()}>{asRows(examQueue.data).length ? <div className="handoff-list">{asRows(examQueue.data).map(row => { const id = asNumber(row.exam_id); const draft = examResultDraft[String(id)] || ''; return <div className="exam-result-row" key={String(row.exam_id)}><span><strong>{asText(row.patient_name, '未命名患者')} · {asText(row.item_name)}</strong><small>{asText(row.department_name, '未匹配科室')} · {asText(row.doctor_name, '医生未提供')} · ¥{asText(row.fee, '0.00')} · {humanStatus(row.status)}</small></span><label className="input-field"><span>检查结果</span><input value={draft} onChange={event => setExamResultDraft(previous => ({ ...previous, [String(id)]: event.target.value }))} placeholder="填写可回看的检查结论" /></label><button type="button" className="button button--quiet" disabled={recordExamResult.isPending || !draft.trim()} onClick={() => recordExamResult.mutate(id)}>{recordExamResult.isPending ? '回填中' : '回填结果'}</button></div> })}</div> : <EmptyState icon={<FileText size={18} />} title="暂无待回填检查" description="已支付且尚未出结果的检查单会自动进入这里。" />}</QueryState>{recordExamResult.isError && <div className="action-error" role="alert"><AlertTriangle size={16} /><span>{actionErrorText(recordExamResult.error)}</span></div>}</Panel>}
  </div>
}

function Detail({ mode, selected, now, note, setNote, reviewQuestion, setReviewQuestion, reviewNote, setReviewNote, treatment, setTreatment, examName, setExamName, examFee, setExamFee, drugName, setDrugName, drugDosage, setDrugDosage, drugFrequency, setDrugFrequency, drugDays, setDrugDays, drugQuantity, setDrugQuantity, drugUnitPrice, setDrugUnitPrice, triageDepts, triageDoctors, overrideDeptId, setOverrideDeptId, overrideDoctorId, setOverrideDoctorId, scheduleRows, rescheduleTargetId, setRescheduleTargetId, onReschedule, busy, actionError, onClose, onTriage, onCheckIn, onCancel, onSave, onFinish, onCreateExam, onCreatePrescription }: { mode: QueueMode; selected: Row; now: number; note: string; setNote: (value: string) => void; reviewQuestion: string; setReviewQuestion: (value: string) => void; reviewNote: string; setReviewNote: (value: string) => void; treatment: string; setTreatment: (value: string) => void; examName: string; setExamName: (value: string) => void; examFee: string; setExamFee: (value: string) => void; drugName: string; setDrugName: (value: string) => void; drugDosage: string; setDrugDosage: (value: string) => void; drugFrequency: string; setDrugFrequency: (value: string) => void; drugDays: string; setDrugDays: (value: string) => void; drugQuantity: string; setDrugQuantity: (value: string) => void; drugUnitPrice: string; setDrugUnitPrice: (value: string) => void; triageDepts: Row[]; triageDoctors: Row[]; overrideDeptId: string; setOverrideDeptId: (v: string) => void; overrideDoctorId: string; setOverrideDoctorId: (v: string) => void; scheduleRows: Row[]; rescheduleTargetId: string; setRescheduleTargetId: (v: string) => void; onReschedule: () => void; busy: boolean; actionError: unknown; onClose: () => void; onTriage: (action: string) => void; onCheckIn: () => void; onCancel: () => void; onSave: () => void; onFinish: () => void; onCreateExam: () => void; onCreatePrescription: () => void }) {
  const info = completeness(selected, mode)
  const config = configs[mode]
  const appointmentTime = `${dateText(selected.work_date)} ${periodText(selected.period)}`
  const registrationState = registrationStatus(selected)
  const checkedIn = ['CHECKED_IN', 'WAITING_DOCTOR'].includes(asText(selected.episode_status, ''))
  const frontdeskStatusText = frontdeskAppointmentStatus(selected)
  // 服务端只接受 PENDING 状态的复核动作；NEED_MORE_INFO 只能等患者回复后重新入队。
  const triageActionable = asBoolean(selected.actionable)
  const riskRow = asBoolean(selected.red_flag)
  // 病历与医嘱都要求挂号已支付且未结诊，前端不提供会被服务端拒绝的入口。
  const paidRegistration = asText(selected.payment_status) === 'PAID'
  const recordWritable = paidRegistration && !closedRegistrationStatuses.includes(registrationState)
  const draftReady = hasValue(selected.record_id) && selected.record_status === 'DRAFT'
  return <div className="detail-content">
    <div className="detail-main">
      <div className="detail-status"><StatusPill value={riskRow ? '风险优先' : mode === 'frontdesk' ? frontdeskStatusText : humanStatus(mode === 'triage' ? selected.status : registrationState)} tone={statusTone(selected)} /><span>{asText(selected.doctor_name, '未匹配医生')}</span><span className="detail-status-meta">{waitText(selected, now)}</span></div>
      {mode === 'frontdesk' && <section className="detail-section"><div className="detail-section-heading"><span className="eyebrow">挂号核验</span><h3>预约事实</h3></div><div className="detail-grid"><KeyValue label="患者" value={selected.patient_name} /><KeyValue label="预约状态" value={frontdeskStatusText} /><KeyValue label="支付状态" value={humanStatus(selected.payment_status)} /><KeyValue label="科室与医生" value={`${asText(selected.department_name, '待匹配科室')} · ${asText(selected.doctor_name, '待匹配医生')}`} /><KeyValue label="就诊时间" value={appointmentTime} muted /></div></section>}
      {mode === 'triage' && <><section className="detail-section"><div className="detail-section-heading"><span className="eyebrow">临床证据</span><h3>事实与证据</h3></div><div className="detail-grid"><KeyValue label="患者描述" value={selected.last_user_message || selected.chief_complaint} /><KeyValue label="信息完整度" value={`${info.value}${info.complete ? ' · 已齐全' : ' · 仍有缺口'}`} /><KeyValue label="系统依据" value={selected.reason} /><KeyValue label="当前建议路径" value={`${asText(selected.department_name || selected.department, '待匹配科室')} · ${asText(selected.doctor_name, '待匹配医生')}`} /></div></section><div className="boundary-callout"><AlertTriangle size={17} /><div><strong>人工边界</strong><span>{config.boundary}</span></div></div></>}
      {mode === 'doctor' && <><section className="detail-section"><div className="detail-section-heading"><span className="eyebrow">分诊摘要</span><h3>分诊事实</h3></div><div className="detail-grid"><KeyValue label="患者描述" value={selected.chief_complaint || selected.last_user_message} /><KeyValue label="既往史" value={selected.past_history} /><KeyValue label="过敏史" value={selected.allergic_history} /><KeyValue label="病历状态" value={selected.record_id ? humanStatus(selected.record_status) : '尚未建立'} /><KeyValue label="预约时间" value={appointmentTime} muted /></div></section><div className="boundary-callout"><UserRound size={17} /><div><strong>临床边界</strong><span>{config.boundary}</span></div></div></>}
    </div>
    <aside className="detail-actions-column"><span className="eyebrow">允许操作</span><h3>{mode === 'frontdesk' ? '预约与号源' : mode === 'triage' ? '风险复核' : '接诊记录'}</h3><p className="detail-action-boundary">{config.boundary}</p>
      {mode === 'triage' && <><label className="input-field"><span>改派科室（可选）</span><select value={overrideDeptId || String(selected.department_id || '')} onChange={e => setOverrideDeptId(e.target.value)}><option value="">保持原推荐科室</option>{triageDepts.map(d => <option key={String(d.id)} value={String(d.id)}>{asText(d.name)}</option>)}</select></label><label className="input-field"><span>改派医生（可选）</span><select value={overrideDoctorId} onChange={e => setOverrideDoctorId(e.target.value)}><option value="">自动匹配本科室有号源医生</option>{triageDoctors.filter(doc => !(overrideDeptId || selected.department_id) || String(doc.department_id) === String(overrideDeptId || selected.department_id)).map(doc => <option key={String(doc.id)} value={String(doc.id)}>{asText(doc.name)} · {asText(doc.title, '医师')}</option>)}</select></label><label className="input-field"><span>发送给患者的补充问题</span><textarea value={reviewQuestion} onChange={event => setReviewQuestion(event.target.value)} placeholder="只写需要患者回答的关键事实，例如症状开始时间和是否持续加重。" /></label><label className="input-field"><span>临床复核备注</span><textarea value={reviewNote} onChange={event => setReviewNote(event.target.value)} placeholder="记录本次复核依据或转人工原因。" /></label></>}
      {mode === 'doctor' && <><label className="input-field"><span>诊断记录</span><textarea value={note} onChange={event => setNote(event.target.value)} placeholder="填写已确认的临床判断；完成接诊前必须填写。" /></label><label className="input-field"><span>处理意见</span><textarea value={treatment} onChange={event => setTreatment(event.target.value)} placeholder="填写治疗、复诊或转诊安排；完成接诊前必须填写。" /></label></>}
      {mode === 'doctor' && <div className="doctor-order-tools"><span className="eyebrow">临床医嘱</span><label className="input-field"><span>检查项目</span><input value={examName} onChange={event => setExamName(event.target.value)} placeholder="例如：血常规" /></label><label className="input-field"><span>检查费用</span><input value={examFee} onChange={event => setExamFee(event.target.value)} inputMode="decimal" placeholder="例如：20.00" /></label><button type="button" className="button button--quiet" disabled={busy || !recordWritable || !examName.trim() || !examFee.trim()} onClick={onCreateExam}>开立检查</button><label className="input-field"><span>处方药品</span><input value={drugName} onChange={event => setDrugName(event.target.value)} placeholder="例如：对乙酰氨基酚" /></label><div className="detail-grid"><label className="input-field"><span>剂量</span><input value={drugDosage} onChange={event => setDrugDosage(event.target.value)} placeholder="例如：每次 0.5g" /></label><label className="input-field"><span>频次</span><input value={drugFrequency} onChange={event => setDrugFrequency(event.target.value)} placeholder="例如：每日 3 次" /></label><label className="input-field"><span>天数</span><input value={drugDays} onChange={event => setDrugDays(event.target.value)} inputMode="numeric" placeholder="例如：3" /></label><label className="input-field"><span>数量</span><input value={drugQuantity} onChange={event => setDrugQuantity(event.target.value)} inputMode="decimal" placeholder="例如：9" /></label><label className="input-field"><span>单价</span><input value={drugUnitPrice} onChange={event => setDrugUnitPrice(event.target.value)} inputMode="decimal" placeholder="例如：2.50" /></label></div><button type="button" className="button button--quiet" disabled={busy || !recordWritable || !drugName.trim() || !drugDosage.trim() || !drugFrequency.trim() || !drugDays.trim() || !drugQuantity.trim() || !drugUnitPrice.trim()} onClick={onCreatePrescription}>开立处方</button></div>}
      {mode === 'doctor' && !recordWritable && <p className="detail-action-note">挂号需完成支付且未结诊后，才能保存病历或开立医嘱。</p>}
      {mode === 'doctor' && recordWritable && !draftReady && <p className="detail-action-note">先保存病历草稿，再完成接诊。</p>}
      {mode === 'triage' && !triageActionable && <p className="detail-action-note">这条建议已发出补充问题，需等待患者回复后才会重新进入可处理状态。</p>}
      {mode === 'triage' && triageActionable && riskRow && (
        <div className="p-2.5 rounded-lg bg-[#fef2f1] border border-[var(--danger)]/20 text-xs text-[#991b1b] space-y-1.5">
          <div>命中红旗危急征象：不可直接确认普通门诊；请确认急诊分流或填写备注后转人工医生接管。</div>
          {!reviewNote.trim() && (
            <button type="button" className="underline font-medium" onClick={() => setReviewNote('高风险症状已核对，立即转急诊/人工医生接管。')}>
              一键填入急诊接管备注
            </button>
          )}
        </div>
      )}
      {mode === 'frontdesk' && !closedRegistrationStatuses.includes(registrationState) && (
        <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] space-y-2 mb-2 text-xs">
          <div className="font-semibold text-[var(--text)]">改约换号（调整医生或时段）</div>
          <select className="w-full px-2.5 py-1.5 rounded border border-[var(--line)] bg-white" value={rescheduleTargetId} onChange={e => setRescheduleTargetId(e.target.value)}>
            <option value="">选择可约目标排班…</option>
            {scheduleRows.filter(s => asNumber(s.status, 1) === 1 && asNumber(s.remain_num) > 0).slice(0, 40).map(s => (
              <option key={String(s.schedule_id)} value={String(s.schedule_id)}>
                {asText(s.department_name)} · {asText(s.doctor_name)} · {dateText(s.work_date)} {periodText(s.period)} (余 {asText(s.remain_num)})
              </option>
            ))}
          </select>
          <button type="button" className="button button--quiet button--full" disabled={busy || !rescheduleTargetId} onClick={onReschedule}>
            确认改约换号
          </button>
        </div>
      )}
      <div className="detail-actions">{mode === 'triage' && <><button type="button" className="button button--quiet" disabled={busy || !triageActionable || riskRow || reviewQuestion.trim().length < 6} onClick={() => onTriage('REQUEST_INFO')}>请求补充</button><button type="button" className="button button--primary" disabled={busy || !triageActionable} onClick={() => onTriage('CONFIRM')}>{riskRow ? '确认急诊分流' : '确认分流'}<Check size={15} /></button><button type="button" className="button button--danger" disabled={busy || !triageActionable || reviewNote.trim().length < 2} onClick={() => onTriage('REJECT')}>转人工医生</button></>}{mode === 'frontdesk' && <>{registrationState === 'PAID' && !checkedIn && <button type="button" className="button button--primary" disabled={busy} onClick={onCheckIn}>到院签到<Check size={15} /></button>}<button type="button" className="button button--danger" disabled={busy || closedRegistrationStatuses.includes(registrationState)} onClick={onCancel}>取消预约<X size={15} /></button></>}{mode === 'doctor' && <><button type="button" className="button button--outline" disabled={busy || !recordWritable || !note.trim() || !treatment.trim()} onClick={onSave}>保存病历</button><button type="button" className="button button--primary" disabled={busy || !recordWritable || !draftReady || !note.trim() || !treatment.trim()} onClick={onFinish}>完成接诊<Check size={15} /></button></>}</div>
      {busy && <ProcessingNotice>正在提交业务动作，请勿重复点击。</ProcessingNotice>}
      {Boolean(actionError) && <div className="action-error" role="alert"><AlertTriangle size={16} /><span>{actionErrorText(actionError)}</span></div>}
      <div className="detail-action-note"><Clock3 size={15} /><span>所有状态仍以服务端返回为准。</span></div>
    </aside>
  </div>
}
