import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, CircleAlert, Clock3, FileText, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { asNumber, asObject, asRows, asText, dateText, humanStatus, periodText, type Row } from '../lib/types'
import { EmptyState, KeyValue, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill, SuccessNotice } from '../components/Primitives'

type Message = { role: 'user' | 'assistant'; content: string }

export function PatientCase() {
  const client = useQueryClient()
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [suggestion, setSuggestion] = useState<Row | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)
  const started = useRef(false)
  const session = useQuery({ queryKey: ['patient-session'], queryFn: () => api.get<Row>('/patient/session/current') })
  const episode = useQuery({ queryKey: ['patient-episode'], queryFn: () => api.get<Row>('/patient/episode/current') })
  const sessionId = asNumber(session.data?.session_id || session.data?.sessionId, 0) || null
  const history = useQuery({ queryKey: ['patient-history', sessionId], enabled: Boolean(sessionId), queryFn: () => api.get<Row>('/patient/session/history', { sessionId }) })
  const episodeId = asNumber(history.data?.episodeId || episode.data?.id, 0) || null
  const facts = useQuery({ queryKey: ['patient-facts', episodeId], enabled: Boolean(episodeId), queryFn: () => api.get<Row[]>('/patient/episode/facts', { episodeId }) })
  const slots = useQuery({ queryKey: ['patient-slots', suggestion?.suggestion_id], enabled: Boolean(suggestion?.suggestion_id && !suggestion?.red_flag && suggestion?.status === 'CONFIRMED'), queryFn: () => api.get<Row[]>('/patient/available-slots', { suggestionId: suggestion?.suggestion_id }) })

  useEffect(() => {
    const historyData = history.data
    if (Array.isArray(historyData?.messages)) setMessages(historyData.messages.filter(item => item && typeof item === 'object').map(item => ({ role: item.role === 'user' ? 'user' : 'assistant', content: asText(item.content, '') })))
    if (historyData?.suggestion && typeof historyData.suggestion === 'object') setSuggestion(historyData.suggestion as Row)
  }, [history.data])

  const startSession = useMutation({ mutationFn: () => api.post<Row>('/patient/session', { forceNew: false }), onSuccess: () => { client.invalidateQueries({ queryKey: ['patient-session'] }); client.invalidateQueries({ queryKey: ['patient-episode'] }) } })
  useEffect(() => {
    if (session.data?.status === 'EMPTY' && !started.current) { started.current = true; startSession.mutate() }
  }, [session.data?.status])

  async function send() {
    const value = input.trim()
    if (!value || !sessionId || streaming) return
    setInput(''); setStreaming(true)
    setMessages(previous => [...previous, { role: 'user', content: value }, { role: 'assistant', content: '' }])
    try {
      await api.stream('/patient/chat', { sessionId, msg: value }, chunk => setMessages(previous => { const next = [...previous]; const last = next[next.length - 1] || { role: 'assistant' as const, content: '' }; next[next.length - 1] = { ...last, content: `${last.content}${chunk}` }; return next }))
      client.invalidateQueries({ queryKey: ['patient-history', sessionId] }); client.invalidateQueries({ queryKey: ['patient-facts'] }); client.invalidateQueries({ queryKey: ['patient-episode'] })
    } catch (error) { setMessages(previous => [...previous, { role: 'assistant', content: error instanceof Error ? error.message : '暂时无法连接导诊服务，请稍后重试。' }]) } finally { setStreaming(false) }
  }

  const triage = useMutation({ mutationFn: () => api.post<Row>('/patient/triage', undefined, { sessionId, complaint: messages.filter(message => message.role === 'user').map(message => message.content).join('，') }), onSuccess: value => { setSuggestion(value); client.invalidateQueries({ queryKey: ['patient-history', sessionId] }); client.invalidateQueries({ queryKey: ['patient-episode'] }) } })
  const confirmFact = useMutation({ mutationFn: (payload: { factId: number; accepted: boolean }) => api.post<Row>('/patient/episode/facts/confirm', { episodeId, ...payload }), onSuccess: () => client.invalidateQueries({ queryKey: ['patient-facts', episodeId] }) })
  const register = useMutation({ mutationFn: () => api.post<Row>('/patient/register', undefined, { suggestionId: suggestion?.suggestion_id, scheduleId: selectedSlot }), onSuccess: () => { client.invalidateQueries({ queryKey: ['patient-history', sessionId] }); client.invalidateQueries({ queryKey: ['patient-episode'] }) } })
  const thread = messages.length ? messages : [{ role: 'assistant' as const, content: '从最困扰你的地方开始即可。请描述部位、开始时间、活动变化，以及是否伴随发热或胸痛。' }]
  const factRows = asRows(facts.data)
  const slotRows = asRows(slots.data)

  return <div className="page-stack patient-case-page">
    <PageHeader eyebrow="" title="当前就医事件" description="" />
    <div className="case-status-strip"><div><span>当前事件</span><strong>{asText(episode.data?.status, '正在建立')}</strong></div><div><span>会话编号</span><strong>{sessionId ? `#${sessionId}` : '准备中'}</strong></div><StatusPill value={streaming ? '正在记录' : '可继续描述'} tone={streaming ? 'warning' : 'positive'} /></div>
    <div className="patient-grid">
      <Panel className="conversation-panel"><SectionHeading eyebrow="CARE EVENT" title="门诊导诊" meta="" actions={<span className="thread-count">{messages.length} 条记录</span>} /><div className="message-thread">{thread.map((message, index) => <div className={`chat-line chat-line--${message.role}`} key={`${index}-${message.content}`}><span className="chat-avatar">{message.role === 'user' ? '我' : 'C'}</span><div className="chat-body"><small>{message.role === 'user' ? '你' : 'CareNexus 导诊助手'}</small><div className="chat-bubble">{message.content || '正在整理…'}</div></div></div>)}</div><div className="composer-box"><textarea value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send() } }} disabled={!sessionId || streaming} placeholder={sessionId ? '例如：我从昨晚开始胸闷，活动后更明显' : '正在建立本次就医事件…'} /><div className="composer-footer"><button className="button button--primary" onClick={() => void send()} disabled={!input.trim() || !sessionId || streaming}>{streaming ? '整理中' : '发送'}<ArrowUpRight size={16} /></button></div></div></Panel>
      <aside className="patient-side-stack">
        <Panel><SectionHeading eyebrow="FACT LEDGER" title="待确认事实" meta={<span className="inline-count">{factRows.length}</span>} /><QueryState query={facts} onRetry={() => facts.refetch()}>{factRows.length ? <div className="fact-stack">{factRows.map(fact => <div className="fact-card" key={String(fact.id)}><div><span>{asText(fact.fact_key)}</span><strong>{asText(fact.fact_value)}</strong></div><StatusPill value={humanStatus(fact.status)} tone={fact.status === 'EXTRACTED' ? 'warning' : 'positive'} />{fact.status === 'EXTRACTED' && <div className="fact-buttons"><button className="button button--quiet" onClick={() => confirmFact.mutate({ factId: asNumber(fact.id), accepted: false })}>不准确</button><button className="button button--outline" onClick={() => confirmFact.mutate({ factId: asNumber(fact.id), accepted: true })}><Check size={14} />确认</button></div>}</div>)}</div> : <EmptyState icon={<FileText size={18} />} title="还没有结构化事实" description="发送症状描述后，系统会把关键事实放在这里。" />}</QueryState></Panel>
        <Panel className="next-action-panel"><SectionHeading eyebrow="NEXT ACTION" title="风险分流" />{sessionId && !suggestion && <button className="button button--primary button--full" onClick={() => triage.mutate()} disabled={triage.isPending || !messages.some(message => message.role === 'user')}>{triage.isPending ? '正在生成分流建议' : '开始风险分流'}<ArrowUpRight size={16} /></button>}</Panel>
        {suggestion && <Panel className={`suggestion-panel ${suggestion.red_flag ? 'suggestion-panel--risk' : ''}`}><SectionHeading eyebrow="TRIAGE SIGNAL" title={suggestion.red_flag ? '需要人工优先处理' : '分流建议已生成'} /><div className="suggestion-route"><span>推荐路径</span><strong>{asText(suggestion.department_name, '待临床确认')}</strong><small>{asText(suggestion.doctor_name, '暂未匹配医生')} · 置信度 {suggestion.confidence ? `${Math.round(asNumber(suggestion.confidence) * 100)}%` : '未提供'}</small></div><p>{asText(suggestion.reason, '系统未返回可回看的依据，已保留人工复核边界。')}</p>{suggestion.red_flag ? <div className="risk-notice"><CircleAlert size={16} />命中风险规则，请联系急诊或人工医生。</div> : suggestion.status === 'CONFIRMED' && <><div className="slot-stack">{slotRows.slice(0, 4).map(slot => <button className={`slot-card ${selectedSlot === asNumber(slot.id) ? 'is-selected' : ''}`} key={String(slot.id)} onClick={() => setSelectedSlot(asNumber(slot.id))}><span>{dateText(slot.work_date)} · {periodText(slot.period)}</span><small>余 {asText(slot.remain_num)}</small></button>)}</div><button className="button button--primary button--full" disabled={!selectedSlot || register.isPending} onClick={() => register.mutate()}>{register.isPending ? '提交中' : '提交预约申请'}<ArrowUpRight size={16} /></button></>}</Panel>}
      </aside>
    </div>
  </div>
}

export function PatientProgress() {
  const episode = useQuery({ queryKey: ['patient-episode'], queryFn: () => api.get<Row>('/patient/episode/current') })
  const registrations = useQuery({ queryKey: ['patient-registrations'], queryFn: () => api.get<Row[]>('/patient/registrations') })
  const episodeId = asNumber(episode.data?.id, 0) || null
  const timeline = useQuery({ queryKey: ['patient-timeline', episodeId], enabled: Boolean(episodeId), queryFn: () => api.get<Row>('/patient/episode/timeline', { episodeId }) })
  const events = asRows(timeline.data?.timeline || timeline.data?.events)
  const registrationsRows = asRows(registrations.data)
  return <div className="page-stack"><PageHeader eyebrow="" title="就医进展" description="" /><div className="metric-row"><div className="event-summary"><span>当前就医事件</span><strong>{humanStatus(episode.data?.status)}</strong><small>事件编号 {asText(episode.data?.id)}</small></div><Metric label="时间节点" value={events.length} tone="positive" /><Metric label="预约申请" value={registrationsRows.length} /></div><div className="progress-grid"><Panel><SectionHeading eyebrow="" title="状态时间线" actions={<StatusPill value={humanStatus(episode.data?.status)} tone="positive" />} /><QueryState query={timeline} onRetry={() => timeline.refetch()}>{events.length ? <div className="event-timeline">{events.map((event, index) => <div className="event-row" key={`${String(event.id)}-${index}`}><span className="event-marker" /><div><small>{dateText(event.create_time)}</small><strong>{asText(event.event_type)} · {humanStatus(event.to_status)}</strong><p>{asText(event.payload_json, '')}</p></div></div>)}</div> : <EmptyState icon={<Clock3 size={18} />} title="还没有状态事件" description="" />}</QueryState></Panel><Panel><SectionHeading eyebrow="" title="预约申请" /><QueryState query={registrations}>{registrationsRows.length ? <div className="appointment-stack">{registrationsRows.map(row => <div className="appointment-row" key={String(row.registration_id)}><div><strong>{asText(row.department_name)}</strong><span>{asText(row.doctor_name)} · {dateText(row.work_date)} {periodText(row.period)}</span></div><StatusPill value={humanStatus(row.status)} tone={row.status === 'DONE' ? 'positive' : 'neutral'} /></div>)}</div> : <EmptyState icon={<CalendarClockIcon />} title="还没有预约申请" description="" />}</QueryState></Panel></div></div>
}

function CalendarClockIcon() { return <Clock3 size={18} /> }
