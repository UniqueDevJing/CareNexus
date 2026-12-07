import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowUpRight, Check, CircleAlert, Clock3, FileText, LoaderCircle, Plus, RotateCcw, WalletCards } from 'lucide-react'
import { api } from '../lib/api'
import { asBoolean, asNumber, asRows, asText, dateText, humanStatus, periodText, registrationStatus, type Row } from '../lib/types'
import { EmptyState, KeyValue, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'
import { PaymentCountdown } from '../components/PaymentCountdown'

type Message = { role: 'user' | 'assistant'; content: string; state?: 'streaming' | 'error' }

const factLabels: Record<string, string> = {
  primary_symptom: '症状',
  onset_time: '开始时间',
  duration: '持续时长',
  severity: '症状程度',
  aggravating_factor: '加重因素',
  relieving_factor: '缓解因素',
  associated_symptom: '伴随症状',
  medical_history: '既往史'
}

function factLabel(value: unknown) {
  const key = asText(value)
  return factLabels[key] || key.replaceAll('_', ' ')
}

function factValue(factKey: unknown, value: unknown) {
  const key = asText(factKey)
  const text = asText(value, '未说明')
  if (key === 'duration' && ['持续', '持续中', '一直'].includes(text)) return '仍在发生（具体时长未说明）'
  return text
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function reviewerRoleLabel(value: unknown, pending: boolean) {
  const role = asText(value)
  if (role === 'triage_nurse' || role === 'nurse') return '分流护士'
  if (role === 'doctor') return '临床医生'
  if (role === 'clinical_lead') return '临床负责人'
  if (role === 'admin' || role === 'ops_admin') return '医疗运营人员'
  return pending ? '分流护士 / 临床复核人员' : '临床复核人员'
}

function reviewStatusCopy(value: unknown) {
  const status = asText(value)
  if (status === 'PENDING') return '等待临床人员处理'
  if (status === 'NEED_MORE_INFO') return '等待你补充信息'
  if (status === 'CONFIRMED') return '临床已确认，可继续预约'
  if (status === 'ESCALATED') return '已转人工医生或急诊处理'
  if (status === 'REJECTED') return '已转人工服务'
  return '当前状态已同步'
}

export function PatientCase() {
  const client = useQueryClient()
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [suggestion, setSuggestion] = useState<Row | null>(null)
  const [booking, setBooking] = useState<Row | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [streamError, setStreamError] = useState<string | null>(null)
  const [lastFailedInput, setLastFailedInput] = useState('')
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)
  const started = useRef(false)
  const streamAbort = useRef<AbortController | null>(null)
  const session = useQuery({ queryKey: ['patient-session'], queryFn: () => api.get<Row>('/patient/session/current') })
  const episode = useQuery({ queryKey: ['patient-episode'], queryFn: () => api.get<Row>('/patient/episode/current') })
  const sessionId = asNumber(session.data?.session_id || session.data?.sessionId, 0) || null
  const history = useQuery({ queryKey: ['patient-history', sessionId], enabled: Boolean(sessionId), queryFn: () => api.get<Row>('/patient/session/history', { sessionId }), refetchInterval: streaming ? false : 8000, refetchIntervalInBackground: false })
  const episodeId = asNumber(history.data?.episodeId || episode.data?.id, 0) || null
  const facts = useQuery({ queryKey: ['patient-facts', episodeId], enabled: Boolean(episodeId), queryFn: () => api.get<Row[]>('/patient/episode/facts', { episodeId }) })
  const redFlag = asBoolean(suggestion?.red_flag)
  // 号源是否可提交完全由服务端判定；新生成的分流建议在历史刷新前没有该字段，此时回退到状态判断。
  const canBook = !booking && Boolean(suggestion) && !redFlag
    && (suggestion?.can_register === undefined ? suggestion?.status === 'CONFIRMED' : asBoolean(suggestion.can_register))
  const slots = useQuery({ queryKey: ['patient-slots', suggestion?.suggestion_id], enabled: canBook, queryFn: () => api.get<Row[]>('/patient/available-slots', { suggestionId: suggestion?.suggestion_id }) })

  useEffect(() => {
    const historyData = history.data
    if (!streaming && Array.isArray(historyData?.messages)) setMessages(historyData.messages.filter(item => item && typeof item === 'object').map(item => ({ role: item.role === 'user' ? 'user' : 'assistant', content: asText(item.content, '') })))
    if (historyData?.suggestion && typeof historyData.suggestion === 'object') setSuggestion(historyData.suggestion as Row)
    const registered = historyData?.registration && typeof historyData.registration === 'object' ? historyData.registration as Row : null
    if (registered) setBooking(previous => previous && asNumber(previous.registration_id) === asNumber(registered.registration_id) ? { ...registered, payment_deadline: previous.payment_deadline } : registered)
  }, [history.data, streaming])

  useEffect(() => () => {
    // Stop the server stream when leaving the page; otherwise an unmounted view
    // can keep receiving tokens and retain the previous session in memory.
    streamAbort.current?.abort()
  }, [])

  // Session controls are query parameters in the Spring contract; sending them as JSON
  // silently resumes the previous episode and leaves the patient viewing stale facts.
  const startSession = useMutation({ mutationFn: () => api.post<Row>('/patient/session'), onSuccess: () => { client.invalidateQueries({ queryKey: ['patient-session'] }); client.invalidateQueries({ queryKey: ['patient-episode'] }) } })
  const newSession = useMutation({ mutationFn: () => api.post<Row>('/patient/session', undefined, { forceNew: true }), onSuccess: () => { setMessages([]); setSuggestion(null); setBooking(null); setSelectedSlot(null); setStreamError(null); client.invalidateQueries({ queryKey: ['patient-session'] }); client.invalidateQueries({ queryKey: ['patient-episode'] }); client.invalidateQueries({ queryKey: ['patient-history'] }); client.invalidateQueries({ queryKey: ['patient-facts'] }) } })
  useEffect(() => {
    if (session.data?.status === 'EMPTY' && !started.current) { started.current = true; startSession.mutate() }
  }, [session.data?.status])

  async function send(rawInput = input) {
    const value = rawInput.trim()
    if (!value || !sessionId || streaming) return
    setInput(''); setStreaming(true); setStreamError(null); setLastFailedInput(value)
    setMessages(previous => [...previous, { role: 'user', content: value }, { role: 'assistant', content: '', state: 'streaming' }])
    const controller = new AbortController()
    streamAbort.current = controller
    try {
      await api.stream('/patient/chat', { sessionId, msg: value }, chunk => setMessages(previous => { const next = [...previous]; const last = next[next.length - 1] || { role: 'assistant' as const, content: '' }; next[next.length - 1] = { ...last, state: 'streaming', content: `${last.content}${chunk}` }; return next }), controller.signal)
      setMessages(previous => previous.map((message, index) => index === previous.length - 1 ? { ...message, state: undefined } : message))
      setLastFailedInput('')
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] }); client.invalidateQueries({ queryKey: ['patient-facts'] }); client.invalidateQueries({ queryKey: ['patient-episode'] })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      const message = error instanceof Error ? error.message : '暂时无法连接导诊服务，请稍后重试。'
      setStreamError(message)
      setMessages(previous => [...previous, { role: 'assistant', content: message, state: 'error' }])
    } finally { if (streamAbort.current === controller) streamAbort.current = null; setStreaming(false) }
  }

  const triage = useMutation({ mutationFn: () => api.post<Row>('/patient/triage', { sessionId, complaint: messages.filter(message => message.role === 'user').map(message => message.content).join('，') }), onSuccess: value => { setSuggestion(value); client.invalidateQueries({ queryKey: ['patient-history', sessionId] }); client.invalidateQueries({ queryKey: ['patient-episode'] }) } })
  const confirmFact = useMutation({ mutationFn: (payload: { factId: number; accepted: boolean }) => api.post<Row>('/patient/episode/facts/confirm', { episodeId, ...payload }), onSuccess: () => client.invalidateQueries({ queryKey: ['patient-facts', episodeId] }) })
  // 预约结果只使用服务端返回的挂号单、账单与支付时限，不再在前端拼装状态。
  const register = useMutation({
    mutationFn: () => api.post<Row>('/patient/register', undefined, { suggestionId: suggestion?.suggestion_id, scheduleId: selectedSlot }),
    onSuccess: value => {
      setSelectedSlot(null)
      setBooking(value)
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-slots'] })
      client.invalidateQueries({ queryKey: ['patient-bills'] })
      client.invalidateQueries({ queryKey: ['patient-registrations'] })
    },
    onError: () => { setSelectedSlot(null); client.invalidateQueries({ queryKey: ['patient-slots'] }) }
  })
  const thread = messages.length ? messages : [{ role: 'assistant' as const, content: '从最困扰你的地方开始即可。请描述部位、开始时间、活动变化，以及是否伴随发热或胸痛。' }]
  const factRows = asRows(facts.data)
  const slotRows = asRows(slots.data)
  const unconfirmedFacts = factRows.filter(fact => fact.status === 'EXTRACTED').length
  const nextActionTitle = redFlag ? '等待人工处理'
    : booking ? '预约已提交'
      : canBook ? '选择号源并提交预约'
        : suggestion?.status === 'CONFIRMED' ? '暂无可预约号源'
          : '开始风险分流'
  const reviewPending = Boolean(suggestion) && ['PENDING', 'NEED_MORE_INFO'].includes(asText(suggestion?.status))
  const reviewRole = reviewerRoleLabel(suggestion?.reviewer_role, reviewPending)
  const reviewStatusText = reviewStatusCopy(suggestion?.status)

  return <div className="page-stack patient-case-page">
    <PageHeader eyebrow="CARE EVENT" title="当前就医事件" description="描述症状、确认事实，再决定下一步；系统不会跳过人工安全边界。" actions={<button type="button" className="button button--quiet" onClick={() => newSession.mutate()} disabled={newSession.isPending || streaming} aria-busy={newSession.isPending}><Plus size={15} />{newSession.isPending ? '准备中' : '开始新咨询'}</button>} />
    <div className="case-status-strip"><div><span>当前事件</span><strong>{humanStatus(episode.data?.status)}</strong></div><div><span>事件编号</span><strong>{sessionId ? `#${sessionId}` : '准备中'}</strong></div><StatusPill value={streaming ? '正在整理' : messages.length ? '可继续描述' : '等待描述'} tone={streaming ? 'warning' : 'positive'} /></div>
    <div className="patient-grid">
      <Panel className="conversation-panel"><SectionHeading eyebrow="CARE EVENT" title="门诊导诊" meta="" actions={<span className="thread-count">{messages.length} 条记录</span>} /><div className="message-thread" role="log" aria-live="polite" aria-label="导诊对话记录" aria-busy={streaming}>{thread.map((message, index) => { const pending = message.state === 'streaming' && !message.content; const failed = message.state === 'error'; return <div className={`chat-line chat-line--${message.role}`} key={`${index}-${message.content}`}><span className="chat-avatar" aria-hidden="true">{message.role === 'user' ? '我' : 'C'}</span><div className="chat-body"><small>{message.role === 'user' ? '你' : 'CareNexus 导诊助手'}</small><div className={`chat-bubble ${pending ? 'chat-bubble--pending' : ''} ${failed ? 'chat-bubble--error' : ''}`} aria-live={pending || failed ? 'polite' : undefined}>{pending ? <span className="assistant-pending"><LoaderCircle className="spin" size={15} />正在整理你的描述…</span> : message.content}</div></div></div> })}</div><div className="composer-box">{streamError && <div className="composer-error" role="alert"><AlertCircle size={16} /><span>这次消息没有完成发送。{streamError}</span>{lastFailedInput && <button type="button" className="button button--quiet" onClick={() => void send(lastFailedInput)} disabled={streaming}><RotateCcw size={14} />重新发送</button>}</div>}<textarea aria-label="描述症状" value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send() } }} disabled={!sessionId || streaming} placeholder={sessionId ? '例如：我从昨晚开始胸闷，活动后更明显' : '正在建立本次就医事件…'} /><div className="composer-footer"><span className="composer-hint">Enter 发送 · Shift + Enter 换行</span><button type="button" className="button button--primary" onClick={() => void send()} disabled={!input.trim() || !sessionId || streaming} aria-busy={streaming}>{streaming ? '整理中' : '发送'}<ArrowUpRight size={16} /></button></div></div></Panel>
      <aside className="patient-side-stack">
        <Panel><SectionHeading eyebrow="FACT LEDGER" title="待确认信息" meta={<span className="inline-count">{factRows.length} 项</span>} /><QueryState query={facts} onRetry={() => facts.refetch()}>{factRows.length ? <div className="fact-stack">{factRows.map(fact => { const needsConfirmation = fact.status === 'EXTRACTED'; const label = factLabel(fact.fact_key); return <div className={`fact-card ${needsConfirmation ? 'fact-card--needs-confirmation' : ''}`} key={String(fact.id)}><div><span>{label}</span><strong>{factValue(fact.fact_key, fact.fact_value)}</strong></div><StatusPill value={needsConfirmation ? '需要确认' : humanStatus(fact.status)} tone={needsConfirmation ? 'warning' : 'positive'} />{needsConfirmation && <div className="fact-buttons"><button type="button" className="button button--fact-reject" disabled={confirmFact.isPending} onClick={() => confirmFact.mutate({ factId: asNumber(fact.id), accepted: false })}>信息不准确</button><button type="button" className="button button--fact-confirm" disabled={confirmFact.isPending} onClick={() => confirmFact.mutate({ factId: asNumber(fact.id), accepted: true })}><Check size={14} />{confirmFact.isPending ? '确认中' : `确认${label}`}</button>{confirmFact.isError && <span className="fact-action-error" role="alert">确认未完成，请重试。</span>}</div>}</div> })}</div> : <EmptyState icon={<FileText size={18} />} title="还没有结构化事实" description="发送症状描述后，系统会把症状、开始时间和持续时长整理在这里。" />}</QueryState></Panel>
        <Panel className="safety-boundary-panel"><SectionHeading eyebrow="SAFETY BOUNDARY" title="这不是诊断结论" /><div className="safety-boundary-copy"><CircleAlert size={17} /><p>系统只整理信息、识别风险并匹配下一步资源。最终判断由医护人员完成。</p></div></Panel>
        {suggestion && <Panel className={`suggestion-panel ${redFlag ? 'suggestion-panel--risk' : ''}`}><SectionHeading eyebrow="TRIAGE SIGNAL" title={redFlag ? '需要人工优先处理' : '分流路径已生成'} /><div className="suggestion-route"><span>当前推荐路径</span><strong>{asText(suggestion.department_name, '待临床确认')}</strong><small>{asText(suggestion.doctor_name, '暂未匹配医生')} · 置信度 {suggestion.confidence ? `${Math.round(asNumber(suggestion.confidence) * 100)}%` : '未提供'}</small></div><div className="suggestion-review-status"><StatusPill value={humanStatus(suggestion.status)} tone={suggestion.status === 'CONFIRMED' || suggestion.status === 'REGISTERED' ? 'positive' : redFlag ? 'danger' : 'warning'} /><span>{reviewStatusText}</span></div><div className="review-meta-grid"><div><span>负责角色</span><strong>{reviewRole}</strong></div><div><span>当前处理人</span><strong>{suggestion.reviewer ? asText(suggestion.reviewer) : '尚未接单'}</strong></div><div><span>处理时间</span><strong>{suggestion.review_time ? dateText(suggestion.review_time) : '等待处理'}</strong></div></div>{reviewPending && !suggestion.reviewer && <div className="review-waiting-note">等待分流护士或临床复核人员处理，处理结果会自动同步到这里。</div>}{Boolean(suggestion.review_note) && <div className="review-feedback"><span>临床反馈</span><p>{asText(suggestion.review_note)}</p></div>}<div className="review-reason"><span>分流依据</span><p>{asText(suggestion.reason, '系统未返回可回看的依据，已保留人工复核边界。')}</p></div>{Boolean(suggestion.manual_question) && <div className="review-question"><span>人工需要你补充</span><strong>{asText(suggestion.manual_question)}</strong><small>补充后重新发送消息，系统会把这次回复回传给临床复核队列。</small></div>}{redFlag && <div className="risk-notice"><CircleAlert size={16} /><span>{asText(suggestion.red_flag_advice, '命中风险规则，请联系急诊或人工医生。')} 系统不会给出诊断结论。</span></div>}</Panel>}
        <Panel className={`next-action-panel ${redFlag ? 'next-action-panel--risk' : ''}`}><SectionHeading eyebrow="NEXT ACTION" title={nextActionTitle} />{triage.isError && <div className="action-error" role="alert"><AlertCircle size={16} /><span>{errorText(triage.error, '分流建议生成失败，请检查网络后重试。')}</span><button type="button" className="button button--quiet" onClick={() => triage.mutate()} disabled={triage.isPending}><RotateCcw size={14} />重试</button></div>}{!suggestion && <><p className="next-action-copy">先完成症状描述并确认右侧事实，系统才会生成可回看的分流建议。</p>{unconfirmedFacts > 0 && <div className="action-hint">还有 {unconfirmedFacts} 项事实待确认；未确认也可以直接分流，危急情况不会因此被拦住。</div>}<button type="button" className="button button--primary button--full" onClick={() => triage.mutate()} disabled={triage.isPending || !messages.some(message => message.role === 'user')} aria-busy={triage.isPending}>{triage.isPending ? '正在生成分流建议' : '开始风险分流'}<ArrowUpRight size={16} /></button></>}{redFlag && <p className="next-action-copy">当前建议已停在人工安全边界，请按照医护人员指引继续。</p>}{booking && <div className="notice notice--success" role="status"><Check size={16} /><div><strong>预约已提交，挂号单 #{asText(booking.registration_id)}</strong><span>{dateText(booking.work_date)} {periodText(booking.period)} · 支付状态 {humanStatus(booking.payment_status)}</span>{booking.payment_deadline !== undefined && <PaymentCountdown deadline={booking.payment_deadline} />}<Link className="button button--quiet" to="/patient/progress">前往就医进展完成支付</Link></div></div>}{canBook && <QueryState query={slots}>{register.isError && <div className="action-error" role="alert"><AlertCircle size={16} /><span>{errorText(register.error, '预约申请未完成，请刷新号源后重试。')}</span><button type="button" className="button button--quiet" onClick={() => { setSelectedSlot(null); void slots.refetch() }}><RotateCcw size={14} />刷新号源</button></div>}{slotRows.length ? <><div className="slot-stack">{slotRows.slice(0, 4).map(slot => <button type="button" className={`slot-card ${selectedSlot === asNumber(slot.id) ? 'is-selected' : ''}`} key={String(slot.id)} onClick={() => setSelectedSlot(asNumber(slot.id))}><span>{dateText(slot.work_date)} · {periodText(slot.period)}</span><small>余 {asText(slot.remain_num)}</small></button>)}</div><button type="button" className="button button--primary button--full" disabled={!selectedSlot || register.isPending} onClick={() => register.mutate()} aria-busy={register.isPending}>{register.isPending ? '提交中' : '提交预约申请'}<ArrowUpRight size={16} /></button></> : <EmptyState icon={<Clock3 size={18} />} title="暂无可用号源" description="分流路径已生成，但当前没有可提交的号源。请稍后刷新或联系服务台。" />}</QueryState>}{suggestion && !booking && !canBook && !redFlag && <p className="next-action-copy">{suggestion.status === 'CONFIRMED' ? '当前时段没有可提交的号源，请稍后刷新或联系服务台。' : '分流建议正在等待人工确认，确认后才会显示可预约号源。'}</p>}</Panel>
      </aside>
    </div>
  </div>
}

export function PatientProgress() {
  const client = useQueryClient()
  const episode = useQuery({ queryKey: ['patient-episode'], queryFn: () => api.get<Row>('/patient/episode/current') })
  const registrations = useQuery({ queryKey: ['patient-registrations'], queryFn: () => api.get<Row[]>('/patient/registrations'), refetchInterval: 15000, refetchIntervalInBackground: false })
  const records = useQuery({ queryKey: ['patient-records'], queryFn: () => api.get<Row[]>('/patient/records') })
  const exams = useQuery({ queryKey: ['patient-exams'], queryFn: () => api.get<Row[]>('/patient/exam-orders'), refetchInterval: 30000, refetchIntervalInBackground: false })
  const prescriptions = useQuery({ queryKey: ['patient-prescriptions'], queryFn: () => api.get<Row[]>('/patient/prescriptions'), refetchInterval: 30000, refetchIntervalInBackground: false })
  const bills = useQuery({ queryKey: ['patient-bills'], queryFn: () => api.get<Row[]>('/patient/payment/bills'), refetchInterval: 15000, refetchIntervalInBackground: false })
  const balance = useQuery({ queryKey: ['patient-balance'], queryFn: () => api.get<Row>('/patient/payment/balance') })
  const episodeId = asNumber(episode.data?.id, 0) || null
  const timeline = useQuery({ queryKey: ['patient-timeline', episodeId], enabled: Boolean(episodeId), queryFn: () => api.get<Row>('/patient/episode/timeline', { episodeId }), refetchInterval: 15000, refetchIntervalInBackground: false })
  const [expandedRecord, setExpandedRecord] = useState<number | null>(null)
  const [rechargeAmount, setRechargeAmount] = useState('')
  const recordDetail = useQuery({ queryKey: ['patient-record-detail', expandedRecord], enabled: Boolean(expandedRecord), queryFn: () => api.get<Row>('/patient/record/detail', { recordId: expandedRecord }) })
  const events = asRows(timeline.data?.timeline || timeline.data?.events)
  const registrationsRows = asRows(registrations.data)
  const recordRows = asRows(records.data)
  const examRows = asRows(exams.data)
  const prescriptionRows = asRows(prescriptions.data)
  const billRows = asRows(bills.data)
  const payBill = useMutation({ mutationFn: (billId: number) => api.post<Row>('/patient/payment/pay', { billId, channel: 'BALANCE' }), onSuccess: () => { client.invalidateQueries({ queryKey: ['patient-bills'] }); client.invalidateQueries({ queryKey: ['patient-balance'] }); client.invalidateQueries({ queryKey: ['patient-registrations'] }); client.invalidateQueries({ queryKey: ['patient-timeline'] }) } })
  const checkIn = useMutation({ mutationFn: (registrationId: number) => api.post<Row>('/patient/registration/check-in', undefined, { registrationId }), onSuccess: () => { client.invalidateQueries({ queryKey: ['patient-registrations'] }); client.invalidateQueries({ queryKey: ['patient-episode'] }); client.invalidateQueries({ queryKey: ['patient-timeline'] }) } })
  const recharge = useMutation({ mutationFn: () => api.post<Row>('/patient/payment/recharge', { amount: rechargeAmount.trim() }), onSuccess: () => { setRechargeAmount(''); client.invalidateQueries({ queryKey: ['patient-balance'] }) } })
  return <div className="page-stack patient-progress-page"><PageHeader eyebrow="CARE RECORD" title="就医进展" description="挂号、接诊与电子病历汇集在一条可回看的健康记录中。" /><div className="metric-row"><div className="event-summary"><span>当前就医事件</span><strong>{humanStatus(episode.data?.status)}</strong><small>事件编号 {asText(episode.data?.id)}</small></div><Metric label="时间节点" value={events.length} tone="positive" /><Metric label="预约申请" value={registrationsRows.length} /><Metric label="临床资料" value={recordRows.length + examRows.length + prescriptionRows.length} /></div><div className="progress-grid"><Panel><SectionHeading eyebrow="EPISODE TIMELINE" title="状态时间线" actions={<StatusPill value={humanStatus(episode.data?.status)} tone="positive" />} /><QueryState query={timeline} onRetry={() => timeline.refetch()}>{events.length ? <div className="event-timeline">{events.map((event, index) => <div className="event-row" key={`${String(event.id)}-${index}`}><span className="event-marker" /><div><small>{dateText(event.create_time)}</small><strong>{humanStatus(event.event_type)} · {humanStatus(event.to_status)}</strong><p>{asText(event.payload_json, '')}</p></div></div>)}</div> : <EmptyState icon={<Clock3 size={18} />} title="还没有状态事件" description="完成一次预约或接诊后，状态会在这里留下可回看的记录。" />}</QueryState></Panel><Panel><SectionHeading eyebrow="APPOINTMENT" title="预约申请" /><QueryState query={registrations} onRetry={() => registrations.refetch()}>{registrationsRows.length ? <div className="appointment-stack">{registrationsRows.map(row => { const status = registrationStatus(row); const payable = status === 'AWAITING_PAYMENT' && asText(row.payment_status) === 'UNPAID'; const checkInAllowed = status === 'PAID' && asText(row.payment_status) === 'PAID'; return <div className="appointment-row" key={String(row.registration_id)}><div><strong>{asText(row.department_name, '待匹配科室')}</strong><span>{asText(row.doctor_name, '待匹配医生')} · {dateText(row.work_date)} {periodText(row.period)}</span>{payable && <PaymentCountdown deadline={row.payment_deadline} />}{checkIn.isError && <span className="fact-action-error" role="alert">{errorText(checkIn.error, '签到未完成，请刷新后重试。')}</span>}</div><span className="appointment-row-actions"><StatusPill value={humanStatus(status)} tone={status === 'DONE' ? 'positive' : status === 'EXPIRED' ? 'warning' : 'neutral'} />{checkInAllowed && <button type="button" className="button button--quiet" disabled={checkIn.isPending} onClick={() => checkIn.mutate(asNumber(row.registration_id))}>{checkIn.isPending ? '签到中' : '到院签到'}</button>}</span></div> })}</div> : <EmptyState icon={<Clock3 size={18} />} title="还没有预约申请" description="确认分流建议后，系统会根据排班展示可用号源。" />}</QueryState></Panel><Panel><SectionHeading eyebrow="PAYMENT" title="账单与余额" meta={<span>余额 ¥{asText(balance.data?.balance, '0.00')}</span>} /><QueryState query={bills} onRetry={() => bills.refetch()}>{billRows.length ? <div className="appointment-stack">{billRows.map(row => { const unpaid = asText(row.status) === 'UNPAID'; return <div className="appointment-row" key={String(row.id)}><div><strong>{asText(row.description, '医疗服务账单')}</strong><span>{asText(row.department_name, '业务账单')} · ¥{asText(row.amount, '0.00')}</span>{unpaid && row.payment_deadline !== undefined && <PaymentCountdown deadline={row.payment_deadline} />}</div><button type="button" className="button button--quiet" disabled={payBill.isPending || !unpaid} onClick={() => payBill.mutate(asNumber(row.id))}><WalletCards size={15} />{unpaid ? '余额支付' : humanStatus(row.status)}</button></div> })}</div> : <EmptyState icon={<WalletCards size={18} />} title="暂无账单" description="预约、检查或处方产生的账单会在这里展示。" />}</QueryState>{payBill.isError && <div className="action-error" role="alert"><AlertCircle size={16} /><span>{errorText(payBill.error, '支付未完成，请刷新后重试。')}</span></div>}<div className="recharge-box"><label className="input-field"><span>账户充值金额（元）</span><input value={rechargeAmount} onChange={event => setRechargeAmount(event.target.value)} inputMode="decimal" placeholder="例如：100.00" /></label><button type="button" className="button button--quiet" disabled={recharge.isPending || !rechargeAmount.trim()} onClick={() => recharge.mutate()}>{recharge.isPending ? '充值中' : '充值'}</button>{recharge.isError && <span className="fact-action-error" role="alert">{errorText(recharge.error, '充值未完成，请检查金额后重试。')}</span>}</div><p className="detail-action-note">当前仅支持账户余额支付，第三方支付需由服务端验签后开放。</p></Panel></div><div className="records-grid"><Panel><SectionHeading eyebrow="MEDICAL RECORD" title="电子病历" meta={<span>{recordRows.length} 份</span>} /><QueryState query={records} onRetry={() => records.refetch()}>{recordRows.length ? <div className="record-list">{recordRows.map(row => { const id = asNumber(row.id || row.record_id); const expanded = expandedRecord === id; return <article className={`record-card ${expanded ? 'is-expanded' : ''}`} key={String(id)}><button type="button" className="record-card-toggle" aria-expanded={expanded} onClick={() => setExpandedRecord(expanded ? null : id)}><span><strong>{asText(row.department_name, '门诊病历')}</strong><small>{dateText(row.create_time || row.work_date)} · {asText(row.doctor_name, '医生未提供')}</small></span><StatusPill value={humanStatus(row.status)} tone={row.status === 'SUBMITTED' ? 'positive' : 'neutral'} /><span className="record-toggle-label">{expanded ? '收起详情' : '查看详情'}</span></button>{expanded && <QueryState query={recordDetail} onRetry={() => recordDetail.refetch()}>{recordDetail.data && <div className="record-detail-grid"><KeyValue label="主诉" value={recordDetail.data.chief_complaint} /><KeyValue label="现病史" value={recordDetail.data.present_illness} /><KeyValue label="既往史" value={recordDetail.data.past_history} /><KeyValue label="过敏史" value={recordDetail.data.allergy_history} /><KeyValue label="检查" value={recordDetail.data.assistant_exam} /><KeyValue label="诊断" value={recordDetail.data.diagnosis} /><KeyValue label="处理意见" value={recordDetail.data.treatment} /></div>}</QueryState>}</article> })}</div> : <EmptyState icon={<FileText size={18} />} title="还没有电子病历" description="医生提交病历后，完整内容会出现在这里。" />}</QueryState></Panel><Panel><SectionHeading eyebrow="ORDERS" title="检查与用药" /><QueryState query={exams} onRetry={() => { void exams.refetch(); void prescriptions.refetch() }}><div className="clinical-order-list">{examRows.map(row => <div className="clinical-order" key={`exam-${String(row.id)}`}><div><strong>检查 · {asText(row.item_name)}</strong><span>{asText(row.result_text, '结果待回填')}</span></div><StatusPill value={humanStatus(row.status)} tone={row.status === 'RESULT_READY' ? 'positive' : 'neutral'} /></div>)}{prescriptionRows.map(row => <div className="clinical-order" key={`prescription-${String(row.id)}`}><div><strong>处方 · {asText(row.note, '门诊用药')}</strong><span>{asRows(row.items).map(item => `${asText(item.drug_name)} ${asText(item.dosage)}`).join('、') || '药品明细待同步'}</span></div><StatusPill value={humanStatus(row.status)} tone={row.status === 'DISPENSED' ? 'positive' : 'neutral'} /></div>)}{!examRows.length && !prescriptionRows.length && <EmptyState icon={<FileText size={18} />} title="暂无检查或处方" description="医生开立医嘱后，状态和结果会在这里同步。" />}</div></QueryState></Panel></div></div>
}
