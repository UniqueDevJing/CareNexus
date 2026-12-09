import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  AlertCircle, ArrowUpRight, Check, CircleAlert, Clock3, FileText,
  LoaderCircle, Plus, RotateCcw, ShieldAlert, Sparkles, WalletCards
} from 'lucide-react'
import { api } from '../lib/api'
import { useFamilyStore } from '../app/familyStore'
import { asBoolean, asNumber, asRows, asText, dateText, humanStatus, periodText, registrationStatus, type Row } from '../lib/types'
import { EmptyState, KeyValue, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'
import { PaymentCountdown } from '../components/PaymentCountdown'

import {
  type Message, quickReplies, symptomStarters, journeySteps,
  currentJourneyIndex, factLabel, factValue, errorText, reviewerRoleLabel, reviewStatusCopy
} from './patient/patientHelpers'
export { PatientProgress } from './patient/PatientProgressPage'

export function PatientCase() {
  const client = useQueryClient()
  const activePatientId = useFamilyStore(state => state.activePatientId)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [suggestion, setSuggestion] = useState<Row | null>(null)
  const [booking, setBooking] = useState<Row | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [streamError, setStreamError] = useState<string | null>(null)
  const [lastFailedInput, setLastFailedInput] = useState('')
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)
  const [largeText, setLargeText] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(true)
  const started = useRef(false)
  const streamAbort = useRef<AbortController | null>(null)

  const patientParam = activePatientId ? { patientId: activePatientId } : undefined
  const session = useQuery({
    queryKey: ['patient-session', activePatientId],
    queryFn: () => api.get<Row>('/patient/session/current', patientParam)
  })
  const episode = useQuery({
    queryKey: ['patient-episode', activePatientId],
    queryFn: () => api.get<Row>('/patient/episode/current', patientParam)
  })

  const sessionId = asNumber(session.data?.session_id || session.data?.sessionId, 0) || null
  const history = useQuery({
    queryKey: ['patient-history', sessionId],
    enabled: Boolean(sessionId),
    queryFn: () => api.get<Row>('/patient/session/history', { sessionId }),
    refetchInterval: streaming ? false : 8000,
    refetchIntervalInBackground: false
  })
  const episodeId = asNumber(history.data?.episodeId || episode.data?.id, 0) || null
  const facts = useQuery({
    queryKey: ['patient-facts', episodeId, activePatientId],
    enabled: Boolean(episodeId),
    queryFn: () => api.get<Row[]>('/patient/episode/facts', { episodeId, patientId: activePatientId || undefined })
  })

  const redFlag = asBoolean(suggestion?.red_flag)
  const canBook = !booking && Boolean(suggestion) && !redFlag
    && (suggestion?.can_register === undefined ? suggestion?.status === 'CONFIRMED' : asBoolean(suggestion.can_register))
  const slots = useQuery({
    queryKey: ['patient-slots', suggestion?.suggestion_id],
    enabled: canBook,
    queryFn: () => api.get<Row[]>('/patient/available-slots', { suggestionId: suggestion?.suggestion_id })
  })
  const waitlistQuery = useQuery({
    queryKey: ['patient-waitlist', activePatientId],
    queryFn: () => api.get<Row[]>('/patient/waitlist', patientParam)
  })
  const [waitDate, setWaitDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [waitPeriod, setWaitPeriod] = useState<'AM' | 'PM'>('AM')

  useEffect(() => {
    setMessages([])
    setSuggestion(null)
    setBooking(null)
    setSelectedSlot(null)
    setStreamError(null)
    setLastFailedInput('')
    setInput('')
    started.current = false
  }, [activePatientId])

  useEffect(() => {
    const historyData = history.data
    if (!streaming && Array.isArray(historyData?.messages)) {
      setMessages(
        historyData.messages
          .filter(item => item && typeof item === 'object')
          .map(item => ({ role: item.role === 'user' ? 'user' : 'assistant', content: asText(item.content, '') }))
      )
    }
    if (historyData?.suggestion && typeof historyData.suggestion === 'object') {
      setSuggestion(historyData.suggestion as Row)
    } else if (!streaming) {
      setSuggestion(null)
    }
    const registered = historyData?.registration && typeof historyData.registration === 'object'
      ? historyData.registration as Row
      : null
    if (registered) {
      setBooking(previous =>
        previous && asNumber(previous.registration_id) === asNumber(registered.registration_id)
          ? { ...registered, payment_deadline: previous.payment_deadline }
          : registered
      )
    } else if (!streaming) {
      setBooking(null)
    }
  }, [history.data, streaming])

  useEffect(() => () => {
    streamAbort.current?.abort()
  }, [])

  const startSession = useMutation({
    mutationFn: () => api.post<Row>('/patient/session', undefined, patientParam),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['patient-session'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
    },
    onError: err => {
      started.current = false
      toast.error(errorText(err, '创建导诊会话失败，请稍后重试'))
    }
  })

  const newSession = useMutation({
    mutationFn: () => api.post<Row>('/patient/session', undefined, { forceNew: true, ...(patientParam || {}) }),
    onSuccess: () => {
      setMessages([])
      setSuggestion(null)
      setBooking(null)
      setSelectedSlot(null)
      setStreamError(null)
      client.invalidateQueries({ queryKey: ['patient-session'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-history'] })
      client.invalidateQueries({ queryKey: ['patient-facts'] })
    },
    onError: err => toast.error(errorText(err, '新建导诊会话失败'))
  })

  useEffect(() => {
    if (session.data?.status === 'EMPTY' && !started.current && !startSession.isPending) {
      started.current = true
      startSession.mutate()
    }
  }, [session.data?.status, startSession])

  async function send(rawInput = input) {
    const value = rawInput.trim()
    if (!value || !sessionId || streaming) return
    setInput('')
    setStreaming(true)
    setStreamError(null)
    setLastFailedInput(value)
    setMessages(previous => [...previous, { role: 'user', content: value }, { role: 'assistant', content: '', state: 'streaming' }])
    const controller = new AbortController()
    streamAbort.current = controller
    try {
      await api.stream(
        '/patient/chat',
        { sessionId, msg: value },
        chunk => setMessages(previous => {
          const next = [...previous]
          const last = next[next.length - 1] || { role: 'assistant' as const, content: '' }
          next[next.length - 1] = { ...last, state: 'streaming', content: `${last.content}${chunk}` }
          return next
        }),
        controller.signal
      )
      setMessages(previous => previous.map((message, index) => index === previous.length - 1 ? { ...message, state: undefined } : message))
      setLastFailedInput('')
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] })
      client.invalidateQueries({ queryKey: ['patient-facts'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      const message = error instanceof Error ? error.message : '暂时无法连接导诊服务，请稍后重试。'
      setStreamError(message)
      setMessages(previous => {
        const last = previous[previous.length - 1]
        if (last?.role === 'assistant' && last.state === 'streaming' && !last.content) {
          return [...previous.slice(0, -1), { role: 'assistant', content: message, state: 'error' }]
        }
        return [...previous, { role: 'assistant', content: message, state: 'error' }]
      })
    } finally {
      if (streamAbort.current === controller) streamAbort.current = null
      setStreaming(false)
    }
  }

  const triage = useMutation({
    mutationFn: () => api.post<Row>('/patient/triage', {
      sessionId,
      patientId: activePatientId || undefined,
      complaint: messages.filter(message => message.role === 'user').map(message => message.content).join('，')
    }),
    onSuccess: value => {
      setSuggestion(value)
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
    }
  })

  const confirmFact = useMutation({
    mutationFn: (payload: { factId: number; accepted: boolean }) => api.post<Row>('/patient/episode/facts/confirm', {
      episodeId,
      patientId: activePatientId || undefined,
      ...payload
    }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['patient-facts', episodeId] })
  })

  const uploadAttachment = useMutation({
    mutationFn: (payload: { fileName: string; note: string }) => api.post<Row>('/patient/attachment/analyze', {
      episodeId,
      patientId: activePatientId || undefined,
      ...payload
    }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['patient-facts', episodeId] }),
    onError: err => toast.error(errorText(err, '附件解析失败'))
  })

  const register = useMutation({
    mutationFn: () => api.post<Row>('/patient/register', undefined, {
      suggestionId: suggestion?.suggestion_id,
      scheduleId: selectedSlot,
      patientId: activePatientId || undefined
    }),
    onSuccess: value => {
      setSelectedSlot(null)
      setBooking(value)
      toast.success('预约已提交，请及时前往就医进展完成支付')
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-bills'] })
      client.invalidateQueries({ queryKey: ['patient-registrations'] })
    },
    onError: () => {
      setSelectedSlot(null)
      client.invalidateQueries({ queryKey: ['patient-slots'] })
    }
  })

  const joinWaitlist = useMutation({
    mutationFn: () => api.post<Row>('/patient/waitlist/join', {
      patientId: activePatientId || undefined,
      suggestionId: suggestion?.suggestion_id,
      departmentId: asNumber(suggestion?.department_id),
      doctorId: suggestion?.doctor_id ? asNumber(suggestion.doctor_id) : undefined,
      workDate: waitDate,
      period: waitPeriod,
      priority: asText(suggestion?.urgency_level) === 'URGENT_TODAY' ? 2 : 1
    }),
    onSuccess: () => {
      toast.success('已加入智能候补队列，退号或加号时将自动顺位通知')
      client.invalidateQueries({ queryKey: ['patient-waitlist'] })
    },
    onError: err => toast.error(errorText(err, '加入候补失败'))
  })

  const cancelWaitlist = useMutation({
    mutationFn: (waitlistId: number) => api.post('/patient/waitlist/cancel', undefined, {
      waitlistId,
      ...(patientParam || {})
    }),
    onSuccess: () => {
      toast.success('已取消候补')
      client.invalidateQueries({ queryKey: ['patient-waitlist'] })
    },
    onError: err => toast.error(errorText(err, '取消候补失败'))
  })

  const thread = messages.length
    ? messages
    : [{ role: 'assistant' as const, content: '请用日常语言告诉我哪里不舒服，比如部位、持续了多久，以及是否伴随发热、胸痛或呼吸困难。' }]
  const factRows = asRows(facts.data)
  const slotRows = asRows(slots.data)
  const unconfirmedFacts = factRows.filter(fact => fact.status === 'EXTRACTED').length
  const nextActionTitle = redFlag ? '请优先线下急诊处理'
    : booking ? '预约申请已提交'
      : canBook ? '选择号源并提交预约'
        : suggestion?.status === 'CONFIRMED' ? '暂无可预约号源'
          : '生成分诊与挂号建议'
  const reviewPending = Boolean(suggestion) && ['PENDING', 'NEED_MORE_INFO'].includes(asText(suggestion?.status))
  const [selfDeptId, setSelfDeptId] = useState('')
  const departments = useQuery({
    queryKey: ['patient-departments'],
    enabled: reviewPending && !redFlag && !booking,
    queryFn: () => api.get<Row[]>('/patient/departments')
  })
  const departmentRows = asRows(departments.data)
  const resolvedSelfDeptId = selfDeptId
    || (suggestion?.department_id ? String(suggestion.department_id) : '')
    || (departmentRows[0]?.id ? String(departmentRows[0].id) : '')

  const selfConfirm = useMutation({
    mutationFn: () => api.post<Row>('/patient/triage/self-confirm', {
      suggestionId: asNumber(suggestion?.suggestion_id),
      departmentId: Number(resolvedSelfDeptId),
      patientId: activePatientId || undefined
    }),
    onSuccess: value => {
      setSuggestion(previous => previous ? { ...previous, ...value, status: 'CONFIRMED', can_register: true } : value)
      toast.success('已自助确认科室，正在加载可约号源')
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] })
      client.invalidateQueries({ queryKey: ['patient-slots'] })
      client.invalidateQueries({ queryKey: ['patient-episode'] })
      client.invalidateQueries({ queryKey: ['patient-session'] })
    }
  })

  const reviewRole = reviewerRoleLabel(suggestion?.reviewer_role, reviewPending)
  const reviewStatusText = reviewStatusCopy(suggestion?.status)
  const stepIndex = currentJourneyIndex(asText(episode.data?.status, ''), Boolean(suggestion), Boolean(booking))

  return (
    <div className={`page-stack patient-case-page ${largeText ? 'patient-large-text' : ''}`}>
      <PageHeader
        eyebrow="智能导诊"
        title="当前就医事件"
        description="用日常语言描述不适，系统会整理待核对事实并匹配科室与医生；危急症状将立即提示急诊边界。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`button ${largeText ? 'button--primary' : 'button--quiet'}`}
              onClick={() => setLargeText(v => !v)}
            >
              {largeText ? '标准字号' : '关怀大字'}
            </button>
            <button
              type="button"
              className="button button--quiet hidden lg:inline-flex"
              onClick={() => setDrawerOpen(v => !v)}
            >
              {drawerOpen ? '收起档案袋' : '展开档案袋'}
            </button>
            <button
              type="button"
              className="button button--quiet"
              onClick={() => newSession.mutate()}
              disabled={newSession.isPending || streaming}
              aria-busy={newSession.isPending}
            >
              <Plus size={15} />
              {newSession.isPending ? '准备中' : '开始新咨询'}
            </button>
          </div>
        }
      />

      {redFlag && (
        <div className="mb-5 p-4 rounded-xl bg-[#fef2f1] border border-[var(--danger)]/30 text-[var(--danger)] flex items-start gap-3 shadow-xs" role="alert">
          <ShieldAlert size={22} className="shrink-0 mt-0.5" />
          <div>
            <strong className="block text-sm font-semibold">检测到可能需要紧急处理的症状</strong>
            <p className="text-xs sm:text-sm mt-1">
              {asText(suggestion?.red_flag_advice, '请立即前往就近医院急诊科或拨打 120 急救电话，避免线上等待耽误救治。')}
            </p>
          </div>
        </div>
      )}

      {/* 5 步就医脉冲旅程进度条（Care Journey Pulse） */}
      <div className="mb-5 px-4 py-3 rounded-2xl bg-white border border-[#E2E8F0] shadow-[0_1px_3px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto">
          {journeySteps.map((step, idx) => {
            const done = idx < stepIndex
            const active = idx === stepIndex
            return (
              <div key={step.key} className="flex items-center gap-2 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all ${
                    active
                      ? 'bg-[#0B5D66] text-white shadow-xs ring-2 ring-[#0B5D66]/20'
                      : done
                        ? 'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]'
                        : 'bg-[#F1F5F9] text-[#64748B]'
                  }`}
                >
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-[#5EEAD4] animate-pulse" />}
                  {done && <Check size={12} />}
                  {step.label}
                </span>
                {idx < journeySteps.length - 1 && <span className="text-[#CBD5E1] text-xs">→</span>}
              </div>
            )
          })}
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--subtle)]">
          <span>当前状态：<strong className="text-[var(--text)]">{humanStatus(episode.data?.status)}</strong></span>
          <StatusPill value={streaming ? '正在整理' : messages.length ? '对话进行中' : '等待描述'} tone={streaming ? 'warning' : 'positive'} />
        </div>
      </div>

      <div className={`patient-grid ${!drawerOpen ? 'patient-grid--expanded' : ''}`}>
        <Panel className="conversation-panel">
          <SectionHeading
            eyebrow="智能预问诊"
            title="门诊导诊"
            meta=""
            actions={<span className="thread-count">{messages.length} 条记录</span>}
          />
          <div className="message-thread" role="log" aria-live="polite" aria-label="导诊对话记录" aria-busy={streaming}>
            {messages.length === 0 && (
              <div className="mb-2 p-4 rounded-2xl bg-[var(--surface-sunk)] border border-black/8">
                <div className="text-xs font-medium text-[var(--action)] mb-2.5 flex items-center gap-1.5">
                  <Sparkles size={13} />
                  不知道怎么开口？点击下方常见症状卡片直接开始
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {symptomStarters.map(starter => (
                    <button
                      key={starter.title}
                      type="button"
                      disabled={!sessionId || streaming}
                      onClick={() => void send(starter.text)}
                      className="text-left p-3 rounded-xl bg-white border border-black/8 hover:border-[var(--action)] hover:shadow-xs transition-all disabled:opacity-50"
                    >
                      <strong className="block text-xs font-semibold text-[var(--text)]">{starter.title}</strong>
                      <span className="block text-[11px] text-[var(--subtle)] mt-0.5">{starter.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {thread.map((message, index) => {
              const pending = message.state === 'streaming' && !message.content
              const failed = message.state === 'error'
              return (
                <div className={`chat-line chat-line--${message.role}`} key={`${index}-${message.content}`}>
                  <span className="chat-avatar" aria-hidden="true">{message.role === 'user' ? '我' : 'C'}</span>
                  <div className="chat-body">
                    {message.role !== 'user' && <small>CareNexus 导诊助手</small>}
                    <div
                      className={`chat-bubble ${pending ? 'chat-bubble--pending' : ''} ${failed ? 'chat-bubble--error' : ''}`}
                      aria-live={pending || failed ? 'polite' : undefined}
                    >
                      {pending
                        ? <span className="assistant-pending"><LoaderCircle className="spin" size={15} />正在整理你的描述…</span>
                        : message.content}
                    </div>
                  </div>
                </div>
              )
            })}

            {/* 对话流内嵌分诊与挂号方案卡 */}
            {suggestion && !redFlag && (
              <div className="mt-3 p-4 rounded-2xl bg-[#ffffff] border border-[var(--action)]/30 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[var(--line)]">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#e5f1f2] text-[#0b474d]">
                      {suggestion.urgency_level === 'URGENT_TODAY' ? '建议今日就诊' : '常规门诊分流'}
                    </span>
                    <strong className="text-sm font-semibold text-[var(--text)]">
                      推荐：{asText(suggestion.department_name, '待临床确认')}
                      {suggestion.doctor_name ? ` · ${asText(suggestion.doctor_name)}` : ''}
                    </strong>
                  </div>
                  {Boolean(suggestion.location_guide) && (
                    <span className="text-xs text-[var(--action)] font-medium">诊区位置：{asText(suggestion.location_guide)}</span>
                  )}
                </div>
                <p className="text-xs text-[var(--muted)] leading-relaxed">{asText(suggestion.reason)}</p>
                {Boolean(suggestion.alt_department_name) && (
                  <div className="mt-2 p-2 rounded-lg bg-[#fef5e7]/60 text-xs text-[#9a4a06]">
                    <strong>备选鉴别科室：</strong>{asText(suggestion.alt_department_name)}
                    {Boolean(suggestion.alt_condition) ? `（${asText(suggestion.alt_condition)}）` : ''}
                  </div>
                )}
                {Boolean(suggestion.pre_visit_advice) && (
                  <div className="mt-2 text-xs text-[var(--success)] bg-[#e9f7f0]/50 px-2.5 py-1.5 rounded-lg">
                    <strong>诊前提醒：</strong>{asText(suggestion.pre_visit_advice)}
                  </div>
                )}
                {canBook && slotRows.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-[var(--line)] flex flex-wrap items-center gap-2">
                    {slotRows.slice(0, 4).map(slot => (
                      <button
                        key={`inline-slot-${String(slot.id)}`}
                        type="button"
                        onClick={() => setSelectedSlot(asNumber(slot.id))}
                        className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                          selectedSlot === asNumber(slot.id)
                            ? 'bg-[var(--action)] text-white border-[var(--action)]'
                            : 'bg-[var(--surface-sunk)] text-[var(--text)] border-[var(--line)] hover:border-[var(--action)]'
                        }`}
                      >
                        {slot.doctor_name ? `${asText(slot.doctor_name)} · ` : ''}{dateText(slot.work_date)} {periodText(slot.period)} (余{asText(slot.remain_num)})
                      </button>
                    ))}
                    <button
                      type="button"
                      className="button button--primary ml-auto"
                      disabled={!selectedSlot || register.isPending}
                      onClick={() => register.mutate()}
                    >
                      {register.isPending ? '提交中…' : '立即预约所选号源'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="composer-box">
            {/* 快捷回复芯片：降低患者与老年群体打字门槛 */}
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {quickReplies.map(chip => (
                <button
                  key={chip}
                  type="button"
                  disabled={!sessionId || streaming}
                  onClick={() => void send(chip)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-[var(--surface-sunk)] border border-[var(--line)] text-[var(--muted)] hover:border-[var(--action)] hover:text-[var(--action)] transition-colors disabled:opacity-50"
                >
                  <Sparkles size={11} />
                  {chip}
                </button>
              ))}
            </div>

            {streamError && (
              <div className="composer-error" role="alert">
                <AlertCircle size={16} />
                <span>这次消息没有完成发送。{streamError}</span>
                {lastFailedInput && (
                  <button type="button" className="button button--quiet" onClick={() => void send(lastFailedInput)} disabled={streaming}>
                    <RotateCcw size={14} />重新发送
                  </button>
                )}
              </div>
            )}

            <textarea
              aria-label="描述症状"
              value={input}
              onChange={event => setInput(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void send()
                }
              }}
              disabled={!sessionId || streaming}
              placeholder={sessionId ? '例如：我从昨晚开始胸闷，活动后更明显' : '正在建立本次就医事件…'}
            />
            <div className="composer-footer">
              <div className="flex items-center gap-3">
                <span className="composer-hint">Enter 发送 · Shift + Enter 换行</span>
                {Boolean(episodeId) && (
                  <label className="inline-flex items-center gap-1 text-xs text-[var(--action)] cursor-pointer hover:underline">
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        uploadAttachment.mutate({ fileName: file.name, note: input.trim() })
                        e.target.value = ''
                      }}
                    />
                    <Plus size={13} />
                    {uploadAttachment.isPending ? '解析资料中…' : '上传化验单/药盒'}
                  </label>
                )}
              </div>
              <button
                type="button"
                className="button button--primary"
                onClick={() => void send()}
                disabled={!input.trim() || !sessionId || streaming}
                aria-busy={streaming}
              >
                {streaming ? '整理中' : '发送'}
                <ArrowUpRight size={16} />
              </button>
            </div>
          </div>
        </Panel>

        {drawerOpen && <aside className="patient-side-stack">
          <Panel>
            <SectionHeading
              eyebrow="症状确认单"
              title="待确认信息"
              meta={<span className="inline-count">{factRows.length} 项</span>}
            />
            <QueryState query={facts} onRetry={() => facts.refetch()}>
              {factRows.length ? (
                <div className="fact-stack">
                  {factRows.map(fact => {
                    const needsConfirmation = fact.status === 'EXTRACTED'
                    const label = factLabel(fact.fact_key)
                    return (
                      <div className={`fact-card ${needsConfirmation ? 'fact-card--needs-confirmation' : ''}`} key={String(fact.id)}>
                        <div>
                          <span>{label}</span>
                          <strong>{factValue(fact.fact_key, fact.fact_value)}</strong>
                        </div>
                        <StatusPill value={needsConfirmation ? '需要确认' : humanStatus(fact.status)} tone={needsConfirmation ? 'warning' : 'positive'} />
                        {needsConfirmation && (
                          <div className="fact-buttons">
                            <button
                              type="button"
                              className="button button--fact-reject"
                              disabled={confirmFact.isPending}
                              onClick={() => confirmFact.mutate({ factId: asNumber(fact.id), accepted: false })}
                            >
                              信息不准确
                            </button>
                            <button
                              type="button"
                              className="button button--fact-confirm"
                              disabled={confirmFact.isPending}
                              onClick={() => confirmFact.mutate({ factId: asNumber(fact.id), accepted: true })}
                            >
                              <Check size={14} />
                              {confirmFact.isPending ? '确认中' : `确认${label}`}
                            </button>
                            {confirmFact.isError && <span className="fact-action-error" role="alert">确认未完成，请重试。</span>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={<FileText size={18} />}
                  title="还没有结构化事实"
                  description="发送症状描述后，系统会把症状、开始时间和持续时长整理在这里供你核对。"
                />
              )}
            </QueryState>
          </Panel>

          {suggestion && (
            <Panel className={`suggestion-panel ${redFlag ? 'suggestion-panel--risk' : ''}`}>
              <SectionHeading eyebrow="分流结果" title={redFlag ? '需要人工优先处理' : '分流路径已生成'} />
              <div className="suggestion-route">
                <span>当前推荐路径</span>
                <strong>{asText(suggestion.department_name, '待临床确认')}</strong>
                <small>
                  {asText(suggestion.doctor_name, '暂未匹配医生')} · 置信度 {suggestion.confidence ? `${Math.round(asNumber(suggestion.confidence) * 100)}%` : '未提供'}
                </small>
              </div>
              <div className="suggestion-review-status">
                <StatusPill
                  value={humanStatus(suggestion.status)}
                  tone={suggestion.status === 'CONFIRMED' || suggestion.status === 'REGISTERED' ? 'positive' : redFlag ? 'danger' : 'warning'}
                />
                <span>{reviewStatusText}</span>
              </div>
              <div className="review-meta-grid">
                <div><span>负责角色</span><strong>{reviewRole}</strong></div>
                <div><span>当前处理人</span><strong>{suggestion.reviewer ? asText(suggestion.reviewer) : '尚未接单'}</strong></div>
                <div><span>处理时间</span><strong>{suggestion.review_time ? dateText(suggestion.review_time) : '等待处理'}</strong></div>
              </div>
              {reviewPending && !suggestion.reviewer && (
                <div className="review-waiting-note">
                  已同步至分流护士复核队列；若暂无人值守，您可在下方「自助继续」直接选择科室挂号或补充症状重新分流，无需一直等待。
                </div>
              )}
              {Boolean(suggestion.review_note) && (
                <div className="review-feedback"><span>临床反馈</span><p>{asText(suggestion.review_note)}</p></div>
              )}
              <div className="review-reason">
                <span>分流依据</span>
                <p>{asText(suggestion.reason, '系统未返回可回看的依据，已保留人工复核边界。')}</p>
              </div>
              {Array.isArray(suggestion.knowledge_citations) && suggestion.knowledge_citations.length > 0 && (
                <div className="mt-2.5 p-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface-sunk)] space-y-1.5 text-xs">
                  <div className="font-semibold text-[var(--action)]">循证医学指南引用（RAG 知识库召回）</div>
                  {(suggestion.knowledge_citations as Row[]).map((c, idx) => (
                    <div key={idx} className="text-[11px] text-[var(--muted)]">
                      <strong>《{asText(c.title)}》</strong>
                      {Boolean(c.organization) && <span> · {asText(c.organization)}</span>}
                      {Boolean(c.score) && <span className="text-[var(--success)]">（匹配度 {asText(c.score)}）</span>}
                      {Boolean(c.excerpt) && <p className="text-[var(--subtle)] mt-0.5">{asText(c.excerpt)}</p>}
                    </div>
                  ))}
                </div>
              )}
              {Boolean(suggestion.manual_question) && (
                <div className="review-question">
                  <span>人工需要你补充</span>
                  <strong>{asText(suggestion.manual_question)}</strong>
                  <small>补充后重新发送消息，系统会把这次回复回传给临床复核队列。</small>
                </div>
              )}
              {redFlag && (
                <div className="risk-notice">
                  <CircleAlert size={16} />
                  <span>{asText(suggestion.red_flag_advice, '命中风险规则，请联系急诊或人工医生。')} 系统不会给出诊断结论。</span>
                </div>
              )}
            </Panel>
          )}

          <Panel className={`next-action-panel ${redFlag ? 'next-action-panel--risk' : ''}`}>
            <SectionHeading eyebrow="下一步操作" title={nextActionTitle} />
            {triage.isError && (
              <div className="action-error" role="alert">
                <AlertCircle size={16} />
                <span>{errorText(triage.error, '分流建议生成失败，请检查网络后重试。')}</span>
                <button type="button" className="button button--quiet" onClick={() => triage.mutate()} disabled={triage.isPending}>
                  <RotateCcw size={14} />重试
                </button>
              </div>
            )}
            {!suggestion && (
              <>
                <p className="next-action-copy">完成症状描述后，点击下方按钮即可匹配推荐科室、医生与可约号源。</p>
                {unconfirmedFacts > 0 && (
                  <div className="action-hint">还有 {unconfirmedFacts} 项信息待确认；未确认也可以直接分流，危急情况不会因此被拦住。</div>
                )}
                <button
                  type="button"
                  className="button button--primary button--full"
                  onClick={() => triage.mutate()}
                  disabled={triage.isPending || !messages.some(message => message.role === 'user')}
                  aria-busy={triage.isPending}
                >
                  {triage.isPending ? '正在生成分流建议' : '开始风险分流'}
                  <ArrowUpRight size={16} />
                </button>
              </>
            )}
            {redFlag && <p className="next-action-copy">当前建议已停在人工安全边界，请按照医护人员指引或立即线下急诊。</p>}
            {booking && (
              <div className="notice notice--success" role="status">
                <Check size={16} />
                <div>
                  <strong>预约已提交，挂号单 #{asText(booking.registration_id)}</strong>
                  <span>{dateText(booking.work_date)} {periodText(booking.period)} · 支付状态 {humanStatus(booking.payment_status)}</span>
                  {booking.payment_deadline !== undefined && <PaymentCountdown deadline={booking.payment_deadline} />}
                  <Link className="button button--quiet" to="/patient/progress">前往就医进展完成支付</Link>
                </div>
              </div>
            )}
            {canBook && (
              <QueryState query={slots}>
                {register.isError && (
                  <div className="action-error" role="alert">
                    <AlertCircle size={16} />
                    <span>{errorText(register.error, '预约申请未完成，请刷新号源后重试。')}</span>
                    <button type="button" className="button button--quiet" onClick={() => { setSelectedSlot(null); void slots.refetch() }}>
                      <RotateCcw size={14} />刷新号源
                    </button>
                  </div>
                )}
                {slotRows.length ? (
                  <>
                    <div className="slot-stack">
                      {slotRows.slice(0, 8).map(slot => {
                        const windows = Array.isArray(slot.time_slots) ? slot.time_slots as Row[] : []
                        return (
                          <button
                            type="button"
                            className={`slot-card flex-col items-start gap-1 ${selectedSlot === asNumber(slot.id) ? 'is-selected' : ''}`}
                            key={String(slot.id)}
                            onClick={() => setSelectedSlot(asNumber(slot.id))}
                          >
                            <div className="w-full flex items-center justify-between gap-2">
                              <span>{slot.doctor_name ? `${asText(slot.doctor_name)} · ` : ''}{dateText(slot.work_date)} · {periodText(slot.period)}</span>
                              <small>余 {asText(slot.remain_num)}</small>
                            </div>
                            {windows.length > 0 && (
                              <div className="flex flex-wrap gap-1 w-full">
                                {windows.map(w => (
                                  <span key={String(w.window)} className={`text-[10px] px-1.5 py-0.5 rounded ${asNumber(w.remain) > 0 ? 'bg-[#e9f7f0] text-[var(--success)]' : 'bg-[#f1f5f9] text-[#94a3b8] line-through'}`}>
                                    {asText(w.window)} ({asText(w.remain)})
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      className="button button--primary button--full"
                      disabled={!selectedSlot || register.isPending}
                      onClick={() => register.mutate()}
                      aria-busy={register.isPending}
                    >
                      {register.isPending ? '提交中' : '提交预约申请'}
                      <ArrowUpRight size={16} />
                    </button>
                  </>
                ) : (
                  <EmptyState
                    icon={<Clock3 size={18} />}
                    title="暂无可用号源"
                    description="当前时段号源已满，可下方登记智能候补队列，有退号或弹性加号时将自动顺位通知。"
                  />
                )}
              </QueryState>
            )}
            {canBook && Boolean(suggestion?.department_id) && (
              <div className="mt-3 p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] space-y-2 text-xs">
                <div className="font-semibold text-[var(--text)]">心仪时段号源紧张？登记智能候补或错峰</div>
                <div className="flex flex-wrap items-center gap-2">
                  <input type="date" className="px-2 py-1 rounded border border-[var(--line)] bg-white" value={waitDate} onChange={e => setWaitDate(e.target.value)} />
                  <select className="px-2 py-1 rounded border border-[var(--line)] bg-white" value={waitPeriod} onChange={e => setWaitPeriod(e.target.value as 'AM' | 'PM')}>
                    <option value="AM">上午 (AM)</option>
                    <option value="PM">下午 (PM · 推荐错峰)</option>
                  </select>
                  <button type="button" className="button button--quiet" disabled={joinWaitlist.isPending} onClick={() => joinWaitlist.mutate()}>
                    {joinWaitlist.isPending ? '登记中…' : '加入候补队列'}
                  </button>
                </div>
                {asRows(waitlistQuery.data).filter(w => ['WAITING', 'PROMOTED'].includes(asText(w.status))).map(w => (
                  <div key={String(w.id)} className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)]">
                    <span>
                      {asText(w.department_name)} · {dateText(w.work_date)} {periodText(w.period)} ·{' '}
                      <strong className={w.status === 'PROMOTED' ? 'text-[var(--success)]' : 'text-[#b45309]'}>
                        {w.status === 'PROMOTED' ? '已释放余号，请选号预约' : '候补排队中'}
                      </strong>
                    </span>
                    <button type="button" className="text-[11px] underline text-[var(--subtle)]" onClick={() => cancelWaitlist.mutate(asNumber(w.id))}>
                      取消候补
                    </button>
                  </div>
                ))}
              </div>
            )}
            {suggestion && !booking && !canBook && !redFlag && (
              reviewPending ? (
                <div className="flex flex-col gap-3">
                  <p className="next-action-copy">
                    当前正在等待临床复核；若后台暂无人值守，您可以直接自助选择科室查看号源，或补充症状后重新智能分流。
                  </p>
                  {selfConfirm.isError && (
                    <div className="action-error" role="alert">
                      <AlertCircle size={16} />
                      <span>{errorText(selfConfirm.error, '自助确认科室失败，请更换科室后重试。')}</span>
                    </div>
                  )}
                  <label className="input-field">
                    <span>自助选择就诊科室</span>
                    <select
                      value={resolvedSelfDeptId}
                      onChange={event => setSelfDeptId(event.target.value)}
                      disabled={departments.isLoading || selfConfirm.isPending}
                    >
                      {departmentRows.map(dept => (
                        <option key={String(dept.id)} value={String(dept.id)}>
                          {asText(dept.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="button button--primary button--full"
                    disabled={!resolvedSelfDeptId || selfConfirm.isPending}
                    onClick={() => selfConfirm.mutate()}
                    aria-busy={selfConfirm.isPending}
                  >
                    {selfConfirm.isPending ? '正在确认科室...' : '自助确认科室并查看号源'}
                    <ArrowUpRight size={16} />
                  </button>
                  <button
                    type="button"
                    className="button button--quiet button--full"
                    disabled={triage.isPending}
                    onClick={() => triage.mutate()}
                  >
                    <RotateCcw size={14} />
                    {triage.isPending ? '正在重新分流...' : '补充描述后重新智能分流'}
                  </button>
                </div>
              ) : (
                <p className="next-action-copy">
                  {suggestion.status === 'CONFIRMED' ? '当前时段没有可提交的号源，请稍后刷新或联系服务台。' : '分流建议正在等待人工确认，确认后才会显示可预约号源。'}
                </p>
              )
            )}
          </Panel>

          <Panel className="safety-boundary-panel">
            <SectionHeading eyebrow="安全边界" title="辅助导诊，不替代诊断" />
            <div className="safety-boundary-copy">
              <CircleAlert size={17} />
              <p>系统只整理信息、识别风险并匹配科室资源。最终诊断与治疗方案由执业医护人员完成。</p>
            </div>
          </Panel>
        </aside>}
      </div>
    </div>
  )
}
