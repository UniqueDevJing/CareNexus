import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CircleDashed,
  Clock3,
  FileText,
  HeartPulse,
  MessageSquare,
  Pill,
  Sparkles,
  Stethoscope,
  TestTube2,
  Users,
  Wallet
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import type { Row, User } from '../lib/types'
import { useAgentEvidence } from '../domain/evidence'
import { sanitizeForPatient } from '../app/evidence'
import { Button, Empty, ErrorState, Loading, Pill as Chip, Section, Spinner, TextArea } from './primitives'
import { ClaimBlock, FailureNotice, RunClaims } from './evidence'
import { Workspace } from './shell'
import { clockTime, num, relTime, text } from './format'
import { actorLabel, eventLabel, factLabel, relationLabel } from './labels'
import { useNow } from './theme'

/* ============================================================================
   患者 · 我的就医
   一份用患者语言写成的文档：现在到哪一步、下一步做什么、为什么这么建议。
   不展示疾病推断，不展示工具原文，不展示置信度分数——只说能听懂的话。
   ========================================================================== */

type Phase = { key: string; label: string; desc: string }

const PHASES: Phase[] = [
  { key: 'INTAKE', label: '描述症状', desc: '你告诉我们的不舒服' },
  { key: 'TRIAGED', label: '初步分流', desc: '判断该看哪个科' },
  { key: 'BOOKED', label: '预约成功', desc: '号源已锁定' },
  { key: 'CHECKED_IN', label: '到院就诊', desc: '签到、候诊、看诊' },
  { key: 'COMPLETED', label: '完成就诊', desc: '结果与随访' }
]

const PHASE_INDEX: Record<string, number> = {
  INTAKE: 0,
  TRIAGED: 1,
  SLOT_PROPOSED: 1,
  WAITING_CONFIRMATION: 1,
  BOOKED: 2,
  CHECKED_IN: 3,
  WAITING_DOCTOR: 3,
  IN_CONSULTATION: 3,
  ORDERS_PENDING: 3,
  WAITING_RESULTS: 3,
  NEEDS_REVIEW: 3,
  COMPLETED: 4,
  FOLLOW_UP: 4,
  EMERGENCY_GUIDANCE: 1
}

const HEADLINE: Record<string, string> = {
  INTAKE: '正在了解你的情况',
  TRIAGED: '已完成初步分诊',
  SLOT_PROPOSED: '已为你匹配到号源',
  WAITING_CONFIRMATION: '有一个号源等你确认',
  BOOKED: '已预约成功',
  CHECKED_IN: '已签到，请到候诊区等待',
  WAITING_DOCTOR: '候诊中',
  IN_CONSULTATION: '医生正在为你接诊',
  ORDERS_PENDING: '医生已开具医嘱，正在安排',
  WAITING_RESULTS: '检查结果还没出来',
  NEEDS_REVIEW: '需要医生再确认一下',
  COMPLETED: '本次就诊已经完成',
  FOLLOW_UP: '请按医嘱完成随访',
  EMERGENCY_GUIDANCE: '建议你立即前往急诊',
  EMPTY: '还没有进行中的就医'
}

const NEXT_STEP: Record<string, string> = {
  INTAKE: '系统正在整理你描述的情况。如果还有不舒服没说到，可以直接补充。',
  TRIAGED: '我们已给出建议科室。请确认后选择适合你的就诊时间。',
  SLOT_PROPOSED: '请选择一个你能来的时间，确认后号源会为你锁定 15 分钟。',
  WAITING_CONFIRMATION: '号源在等你确认。超时未确认会自动释放给其他人。',
  BOOKED: '请在就诊当天到院，在自助机或服务台签到后进入候诊队列。',
  CHECKED_IN: '你已签到成功，请在候诊区等待叫号。',
  WAITING_DOCTOR: '请留意叫号屏幕，轮到你时会广播你的号。',
  IN_CONSULTATION: '医生正在查看你的资料，请留在诊室外稍等。',
  ORDERS_PENDING: '按医生开具的项目去对应科室检查或取药。',
  WAITING_RESULTS: '结果出来后医生会看到，你不需要额外操作。',
  NEEDS_REVIEW: '有医生正在复核你的情况，通常不会太久。',
  COMPLETED: '你可以在「就医进展」里回看这次的全部记录。',
  FOLLOW_UP: '请按医生写下的时间复诊或反馈情况。',
  EMERGENCY_GUIDANCE: '这不是普通门诊能处理的情况，请立即前往急诊科或拨打 120。',
  EMPTY: '有不舒服时，可以从描述症状开始。'
}


export function PatientConsole({ user }: { user: User }) {
  const now = useNow()
  const queryClient = useQueryClient()

  const episode = useQuery({
    queryKey: ['patient', 'episode', 'console'],
    queryFn: () => api.get<Row>('/patient/episode/current'),
    refetchInterval: 30_000
  })

  const data = episode.data
  const status = text(data?.status) ?? 'EMPTY'
  const episodeId = num(data?.id)
  const runId = text(data?.agentRunId)
  const evidence = useAgentEvidence(runId, 'patient')

  const facts = useQuery({
    queryKey: ['patient', 'facts', episodeId],
    enabled: Boolean(episodeId),
    queryFn: () => api.get<Row[]>('/patient/episode/facts', { episodeId })
  })

  const exams = useQuery({
    queryKey: ['patient', 'exams', 'console'],
    queryFn: () => api.get<Row[]>('/patient/exam-orders')
  })

  const prescriptions = useQuery({
    queryKey: ['patient', 'prescriptions', 'console'],
    queryFn: () => api.get<Row[]>('/patient/prescriptions')
  })

  const confirmFact = useMutation({
    mutationFn: (input: { factId: number; accepted: boolean }) =>
      api.post('/patient/episode/facts/confirm', {
        episodeId,
        factId: input.factId,
        accepted: input.accepted
      }),
    onSuccess: (_result, input) => {
      toast.success(input.accepted ? '已确认，谢谢' : '已标记为不准确')
      void queryClient.invalidateQueries({ queryKey: ['patient', 'facts', episodeId] })
    },
    onError: error => toast.error((error as Error)?.message || '提交失败')
  })

  const pendingFacts = useMemo(
    () => (facts.data ?? []).filter(fact => text(fact.status) === 'EXTRACTED'),
    [facts.data]
  )

  const timeline = Array.isArray(data?.timeline) ? (data.timeline as Row[]) : []
  const tasks = Array.isArray(data?.next_tasks) ? (data.next_tasks as Row[]) : []
  const phase = PHASE_INDEX[status] ?? 0

  if (episode.isLoading) {
    return (
      <div className="cx-care">
        <div className="cx-skel" style={{ height: 180, borderRadius: 'var(--r-lg)' }} />
      </div>
    )
  }

  if (episode.isError) {
    return (
      <div className="cx-care">
        <ErrorState message={(episode.error as Error)?.message ?? '未知错误'} onRetry={() => void episode.refetch()} />
      </div>
    )
  }

  return (
    <Workspace
      spineHidden
      main={
        <div className="cx-care">
          <header id="care-now" className="cx-care-hero">
            <div className="cx-care-status" style={{ color: status === 'EMERGENCY_GUIDANCE' ? 'var(--critical)' : undefined }}>
              <span className="cx-care-pulse" aria-hidden="true" />
              {status === 'COMPLETED' ? '已完成' : status === 'EMPTY' ? '未开始' : '进行中'}
            </div>

            <h1 className="cx-care-h1">{HEADLINE[status] ?? '本次就医进展'}</h1>

            <p className="t-body" style={{ color: 'var(--ink-secondary)', maxWidth: '52ch' }}>
              {text(data?.summary) ?? NEXT_STEP[status] ?? ''}
            </p>

            {status !== 'EMPTY' ? <PhaseBar phase={phase} /> : null}

            <div className="cx-care-next">
              <div className="cx-care-next-label">
                <Clock3 style={{ width: 11, height: 11, marginRight: 4, verticalAlign: -1 }} aria-hidden="true" />
                下一步该做什么
              </div>
              <div className="cx-care-next-text">{NEXT_STEP[status] ?? '请等待医院通知。'}</div>
              {text(data?.update_time) ? (
                <div className="t-meta" style={{ marginTop: 'var(--s3)' }}>
                  最近更新：{relTime(data?.update_time, now) ?? '时间未知'}
                </div>
              ) : null}
            </div>

            {tasks.length ? (
              <div style={{ marginTop: 'var(--s5)', display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
                {tasks.map(task => (
                  <div
                    key={String(task.id)}
                    style={{
                      display: 'flex',
                      gap: 'var(--s4)',
                      alignItems: 'flex-start',
                      padding: 'var(--s4) var(--s5)',
                      borderRadius: 'var(--r-sm)',
                      background: 'var(--caution-wash)',
                      border: '1px solid color-mix(in oklab, var(--caution) 26%, transparent)'
                    }}
                  >
                    <Bell style={{ width: 14, height: 14, color: 'var(--caution)', marginTop: 2 }} aria-hidden="true" />
                    <div>
                      <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 550 }}>{text(task.title) ?? '有一件事等你处理'}</div>
                      {text(task.detail) ? <div className="t-meta" style={{ marginTop: 2 }}>{text(task.detail)}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </header>

          <PatientTriageAndBilling />

          <Section id="care-timeline" title="进展记录">
            {timeline.length === 0 ? (
              <Empty icon={<CircleDashed />} title="还没有进展记录" desc="第一次分诊完成后，这里会显示每一步发生了什么。" />
            ) : (
              <div className="cx-timeline">
                {timeline.map(event => (
                  <div className="cx-tl-item" key={String(event.id)} data-tone={toneOfEvent(text(event.event_type))}>
                    <span className="cx-tl-dot" aria-hidden="true" />
                    <div className="cx-tl-head">
                      <span className="cx-tl-title">{eventLabel(text(event.event_type))}</span>
                      <span className="cx-tl-time">{clockTime(event.create_time) ?? ''}</span>
                    </div>
                    <div className="cx-tl-desc">
                      {actorLabel(text(event.actor_role), true)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {pendingFacts.length ? (
            <Section id="care-facts" title="待你确认" aside={<Chip tone="caution" noDot>{pendingFacts.length} 条</Chip>}>
              <p className="t-meta" style={{ marginBottom: 'var(--s5)' }}>
                下面这些是我们从你的描述里整理出来的。如果准确请点确认，不准确请点纠正——这会直接影响科室建议。
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s4)' }}>
                {pendingFacts.map(fact => (
                  <div key={String(fact.id)} className="cx-claim" data-provenance="system">
                    <div className="cx-claim-head">
                      <span className="cx-claim-marker" aria-hidden="true"><FileText /></span>
                      <div className="cx-claim-main">
                        <div className="cx-claim-title">
                          {factLabel(text(fact.fact_key))}
                          <Chip tone="info" variant="outline" noDot>待确认</Chip>
                        </div>
                        <div className="cx-claim-text">
                          {text(fact.fact_value) ?? '—'}
                          {text(fact.fact_value) !== text(fact.normalized_value) && text(fact.normalized_value) ? (
                            <span className="faint"> · 我们理解为「{text(fact.normalized_value)}」</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="cx-claim-foot">
                      <Button
                        size="sm"
                        variant="primary"
                        icon={confirmFact.isPending ? <Spinner /> : <Check />}
                        disabled={confirmFact.isPending}
                        onClick={() => confirmFact.mutate({ factId: Number(fact.id), accepted: true })}
                      >
                        确认准确
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={confirmFact.isPending}
                        onClick={() => confirmFact.mutate({ factId: Number(fact.id), accepted: false })}
                      >
                        不准确
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          ) : null}

          {runId ? (
            <Section id="care-explained" title="为什么这么建议">
              {evidence.isLoading ? (
                <Loading label="正在整理说明" rows={2} />
              ) : evidence.data ? (
                <>
                  <FailureNotice view={evidence.data} />
                  <div style={{ marginTop: evidence.data.failure.kind === 'OK' ? 0 : 'var(--s4)' }}>
                    <p className="t-body" style={{ color: 'var(--ink-secondary)', marginBottom: 'var(--s5)', maxWidth: '56ch' }}>
                      我们把你的描述和院内资料做了一个初步判断。下面写的是判断依据，最终以医生面诊为准。
                    </p>
                    <RunClaims view={evidence.data} scope="PATIENT" />
                  </div>
                </>
              ) : (
                <Empty
                  icon={<AlertTriangle />}
                  title="这次的说明暂时取不到"
                  desc="不影响你就诊。医生面诊时会重新判断。"
                />
              )}
            </Section>
          ) : null}

          <Section id="care-orders" title="检查与用药">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s5)' }}>
              <OrderBlock
                icon={<TestTube2 />}
                title="检查项目"
                rows={exams.data ?? []}
                empty="暂时没有需要做的检查"
                render={row => ({
                  name: text(row.item_name) ?? text(row.itemName) ?? '检查项',
                  meta: `${text(row.status) === 'RESULT_READY' ? '结果已出' : text(row.status) === 'SAMPLE_COLLECTED' ? '已采样' : '待检查'}${clockTime(row.create_time) ? ` · ${clockTime(row.create_time)}` : ''}`,
                  detail: text(row.result)
                })}
              />
              <OrderBlock
                icon={<Pill />}
                title="用药"
                rows={(prescriptions.data ?? []).flatMap(p =>
                  Array.isArray(p.items) && (p.items as Row[]).length > 0 ? (p.items as Row[]) : [p]
                )}
                empty="暂时没有用药安排"
                render={row => ({
                  name: text(row.drug_name) ?? text(row.drugName) ?? '处方药品',
                  meta: [text(row.dosage), text(row.frequency), num(row.days) ? `${num(row.days)} 天` : undefined]
                    .filter(Boolean)
                    .join(' · ') || '按医嘱服用',
                  detail: undefined
                })}
              />
            </div>
          </Section>

          <Section title="就诊人">
            <PatientProfiles />
          </Section>

          <p className="t-meta" style={{ marginTop: 'var(--s9)', textAlign: 'center' }}>
            本页只显示你本人这一次就医的信息。如有疑问请联系门诊服务台。
          </p>
        </div>
      }
    />
  )
}

function toneOfEvent(type: string | undefined): 'signal' | 'critical' | 'verified' | undefined {
  if (!type) return undefined
  if (type === 'TRIAGE_GENERATED' || type === 'CONSULTATION_STARTED') return 'signal'
  if (type === 'VISIT_COMPLETED' || type === 'CASE_CLOSED') return 'verified'
  return undefined
}

function PhaseBar({ phase }: { phase: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 0, margin: 'var(--s7) 0 0', flexWrap: 'wrap' }}>
      {PHASES.map((item, index) => {
        const done = index < phase
        const current = index === phase
        return (
          <div key={item.key} style={{ flex: '1 1 108px', minWidth: 96, position: 'relative', paddingRight: 'var(--s4)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s3)', marginBottom: 'var(--s3)' }}>
              <span
                aria-hidden="true"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 'var(--r-full)',
                  flex: '0 0 auto',
                  background: done ? 'var(--verified)' : current ? 'var(--signal)' : 'var(--line-strong)',
                  boxShadow: current ? '0 0 0 3px var(--signal-wash)' : undefined
                }}
              />
              <span
                aria-hidden="true"
                style={{ height: 1, flex: 1, background: done ? 'var(--verified)' : 'var(--line)' }}
              />
            </div>
            <div
              style={{
                fontSize: 'var(--fs-xs)',
                fontWeight: current ? 600 : 450,
                color: current ? 'var(--ink)' : done ? 'var(--ink-secondary)' : 'var(--ink-faint)'
              }}
            >
              {item.label}
            </div>
            <div className="t-meta" style={{ fontSize: 'var(--fs-micro)', marginTop: 1, color: 'var(--ink-faint)' }}>
              {item.desc}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function OrderBlock({
  icon,
  title,
  rows,
  empty,
  render
}: {
  icon: React.ReactNode
  title: string
  rows: Row[]
  empty: string
  render: (row: Row) => { name: string; meta: string; detail?: string }
}) {
  return (
    <div className="cx-care-card">
      <div className="cx-care-card-title" style={{ display: 'flex', alignItems: 'center', gap: 'var(--s3)' }}>
        <span style={{ color: 'var(--ink-tertiary)', display: 'flex' }} aria-hidden="true">{icon}</span>
        {title}
        {rows.length ? <Chip noDot variant="outline">{rows.length}</Chip> : null}
      </div>
      {rows.length === 0 ? (
        <div className="t-meta">{empty}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
          {rows.map(row => {
            const view = render(row)
            return (
              <div
                key={String(row.id)}
                style={{
                  display: 'flex',
                  gap: 'var(--s4)',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  padding: 'var(--s3) 0',
                  borderBottom: '1px solid var(--line)'
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 500 }}>{view.name}</div>
                  {view.detail ? <div className="t-meta" style={{ marginTop: 2 }}>{view.detail}</div> : null}
                </div>
                <span className="t-meta" style={{ whiteSpace: 'nowrap' }}>{view.meta}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function PatientProfiles() {
  const profiles = useQuery({
    queryKey: ['patient', 'profiles', 'console'],
    queryFn: () => api.get<Row[]>('/patient/profiles')
  })

  if (profiles.isLoading) return <Loading label="正在加载就诊人" rows={2} />
  const rows = profiles.data ?? []
  if (!rows.length) return <div className="t-meta">还没有登记就诊人。</div>

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s4)' }}>
      {rows.map(profile => {
        const isDefault = profile.is_default === true || profile.is_default === 1
        return (
          <div
            key={String(profile.id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--s3)',
              padding: 'var(--s3) var(--s5)',
              borderRadius: 'var(--r-sm)',
              border: `1px solid ${isDefault ? 'var(--signal-line)' : 'var(--line)'}`,
              background: isDefault ? 'var(--signal-wash)' : 'var(--surface)',
              fontSize: 'var(--fs-sm)'
            }}
          >
            <Users style={{ width: 13, height: 13, color: 'var(--ink-tertiary)' }} aria-hidden="true" />
            {text(profile.name) ?? '未命名'}
            <span className="t-meta">{relationLabel(text(profile.relation))}</span>
            {isDefault ? <Chip tone="signal" noDot>默认</Chip> : null}
          </div>
        )
      })}
    </div>
  )
}

function PatientTriageAndBilling() {
  const queryClient = useQueryClient()
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const [streaming, setStreaming] = useState(false)
  const [suggestion, setSuggestion] = useState<Row | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null)

  const session = useQuery({
    queryKey: ['patient', 'session', 'current', 'console'],
    queryFn: () => api.get<Row>('/patient/session/current')
  })
  const sessionId = num(session.data?.id ?? session.data?.session_id)

  const history = useQuery({
    queryKey: ['patient', 'session', 'history', 'console', sessionId],
    enabled: Boolean(sessionId),
    queryFn: () => api.get<Row[]>('/patient/session/history', { sessionId })
  })

  useEffect(() => {
    if (!history.data) return
    setMessages(
      history.data.map(r => ({
        role: text(r.role) === 'user' ? 'user' : 'assistant',
        content: text(r.content) ?? ''
      }))
    )
  }, [history.data])

  const bills = useQuery({
    queryKey: ['patient', 'bills', 'console'],
    queryFn: () => api.get<Row[]>('/patient/payment/bills')
  })
  const unpaidBills = useMemo(
    () => (bills.data ?? []).filter(b => text(b.status) === 'UNPAID'),
    [bills.data]
  )

  const slots = useQuery({
    queryKey: ['patient', 'slots', 'console', suggestion?.id],
    enabled: Boolean(suggestion && !suggestion.red_flag && !suggestion.needs_confirmation),
    queryFn: () =>
      api.get<Row[]>('/patient/available-slots', {
        suggestionId: num(suggestion?.id),
        departmentId: num(suggestion?.department_id)
      })
  })

  const newSession = useMutation({
    mutationFn: () => api.post<Row>('/patient/session/start'),
    onSuccess: () => {
      setMessages([])
      setSuggestion(null)
      setSelectedSlot(null)
      void queryClient.invalidateQueries({ queryKey: ['patient', 'session', 'current', 'console'] })
      toast.success('已开启新导诊会话')
    }
  })

  async function sendText(contentOverride?: string) {
    const content = (contentOverride ?? input).trim()
    if (!content || !sessionId || streaming) return
    setInput('')
    setStreaming(true)
    setMessages(prev => [...prev, { role: 'user', content }, { role: 'assistant', content: '' }])
    let acc = ''
    try {
      await api.stream('/patient/session/chat/stream', { sessionId, content }, rawChunk => {
        if (!rawChunk || rawChunk === '[DONE]') return
        let delta = rawChunk
        try {
          const parsed = JSON.parse(rawChunk) as { text?: string; delta?: string; content?: string }
          delta = parsed.delta ?? parsed.text ?? parsed.content ?? ''
        } catch {
          // Plain text chunk
        }
        if (!delta) return
        acc += delta
        setMessages(prev => {
          const copy = [...prev]
          copy[copy.length - 1] = { role: 'assistant', content: acc }
          return copy
        })
      })
      void queryClient.invalidateQueries({ queryKey: ['patient', 'episode', 'console'] })
      void queryClient.invalidateQueries({ queryKey: ['patient', 'facts'] })
    } catch (err) {
      toast.error((err as Error)?.message || '发送失败，请重试')
    } finally {
      setStreaming(false)
    }
  }

  const triage = useMutation({
    mutationFn: () => api.post<Row>('/patient/triage', { sessionId }),
    onSuccess: res => {
      setSuggestion(res)
      void queryClient.invalidateQueries({ queryKey: ['patient', 'episode', 'console'] })
      toast.success('已生成智能分流建议')
    },
    onError: err => toast.error((err as Error)?.message || '分流失败')
  })

  const register = useMutation({
    mutationFn: () =>
      api.post<Row>('/patient/register', {
        suggestionId: num(suggestion?.id),
        scheduleId: selectedSlot
      }),
    onSuccess: () => {
      toast.success('预约已提交，请在下方完成费用结算')
      setSelectedSlot(null)
      void queryClient.invalidateQueries({ queryKey: ['patient', 'bills', 'console'] })
      void queryClient.invalidateQueries({ queryKey: ['patient', 'episode', 'console'] })
    },
    onError: err => toast.error((err as Error)?.message || '预约失败')
  })

  const payBill = useMutation({
    mutationFn: (billId: number) => api.post('/patient/payment/pay', { billId, channel: 'BALANCE' }),
    onSuccess: () => {
      toast.success('费用已结算')
      void queryClient.invalidateQueries({ queryKey: ['patient', 'bills', 'console'] })
      void queryClient.invalidateQueries({ queryKey: ['patient', 'episode', 'console'] })
    },
    onError: err => toast.error((err as Error)?.message || '支付失败')
  })

  return (
    <Section
      id="care-triage"
      title="智能预问诊与预约"
      aside={
        <Button size="sm" variant="ghost" disabled={newSession.isPending || streaming} onClick={() => newSession.mutate()}>
          开始新咨询
        </Button>
      }
    >
      <div className="cx-care-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s4)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s2)' }}>
          {[
            '我从昨天开始咳嗽，伴有咳痰，没有发热和呼吸困难，想预约呼吸内科门诊。',
            '最近活动后偶尔心慌胸闷，想约心血管内科看看。',
            '饭后胃胀反酸两天了，没有黑便和呕血。',
            '手臂起红疹伴瘙痒两天，没有呼吸困难。'
          ].map((preset, i) => (
            <Button key={i} size="sm" variant="ghost" disabled={!sessionId || streaming} onClick={() => void sendText(preset)}>
              <Sparkles style={{ width: 12, height: 12 }} aria-hidden="true" />
              {['咳嗽咳痰', '心慌胸闷', '胃胀反酸', '皮肤红疹'][i]}
            </Button>
          ))}
        </div>

        {messages.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)', maxHeight: 240, overflowY: 'auto', padding: 'var(--s3)', background: 'var(--canvas)', borderRadius: 'var(--r-sm)', border: '1px solid var(--line)' }}>
            {messages.map((m, idx) => (
              <div key={idx} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: 'var(--s3) var(--s4)', borderRadius: 'var(--r-sm)', background: m.role === 'user' ? 'var(--signal-wash)' : 'var(--surface)', border: '1px solid var(--line)', fontSize: 'var(--fs-sm)' }}>
                <div className="t-meta" style={{ marginBottom: 2 }}>{m.role === 'user' ? '我' : 'CareNexus 导诊助手'}</div>
                <div>{m.content || (streaming && idx === messages.length - 1 ? '正在整理你的描述…' : '')}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
          <TextArea
            rows={2}
            value={input}
            onChange={e => setInput(e.target.value)}
            disabled={!sessionId || streaming}
            placeholder="用日常语言描述哪里不舒服、持续几天、有无发热胸痛…"
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s3)', justifyContent: 'space-between', alignItems: 'center' }}>
            <Button
              size="sm"
              variant="ghost"
              icon={<Stethoscope />}
              disabled={!sessionId || triage.isPending || !messages.some(m => m.role === 'user')}
              onClick={() => triage.mutate()}
            >
              {triage.isPending ? '正在分流…' : '开始智能分流'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={streaming ? <Spinner /> : <MessageSquare />}
              disabled={!input.trim() || !sessionId || streaming}
              onClick={() => void sendText()}
            >
              {streaming ? '整理中…' : '发送描述'}
            </Button>
          </div>
        </div>

        {suggestion && (
          <div style={{ padding: 'var(--s4)', borderRadius: 'var(--r-sm)', border: '1px solid var(--signal-line)', background: 'var(--signal-wash)', display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--s3)' }}>
              <strong>推荐科室：{text(suggestion.department_name) ?? '待人工复核'} {text(suggestion.doctor_name) ? `· ${text(suggestion.doctor_name)}` : ''}</strong>
              <Chip tone={suggestion.red_flag ? 'critical' : 'signal'} noDot>
                {suggestion.red_flag ? '建议急诊' : '常规分流'}
              </Chip>
            </div>
            <div className="t-meta">{sanitizeForPatient(text(suggestion.reason) ?? '')}</div>
            {(slots.data ?? []).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s2)', alignItems: 'center' }}>
                {(slots.data ?? []).slice(0, 4).map(s => (
                  <Button
                    key={String(s.id)}
                    size="sm"
                    variant={selectedSlot === num(s.id) ? 'primary' : 'ghost'}
                    onClick={() => setSelectedSlot(num(s.id) ?? null)}
                  >
                    {text(s.doctor_name) ?? ''} {text(s.work_date)} {text(s.period) === 'AM' ? '上午' : '下午'} (余{num(s.remain_num) ?? 0})
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="primary"
                  icon={<ArrowUpRight />}
                  disabled={!selectedSlot || register.isPending}
                  onClick={() => register.mutate()}
                >
                  {register.isPending ? '预约中…' : '确认预约'}
                </Button>
              </div>
            )}
          </div>
        )}

        {unpaidBills.length > 0 && (
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--s4)', display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s2)', fontSize: 'var(--fs-sm)', fontWeight: 550 }}>
              <Wallet style={{ width: 14, height: 14, color: 'var(--caution)' }} aria-hidden="true" />
              待支付账单 ({unpaidBills.length})
            </div>
            {unpaidBills.map(b => (
              <div key={String(b.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--s3)', padding: 'var(--s3)', borderRadius: 'var(--r-sm)', background: 'var(--canvas)', border: '1px solid var(--line)' }}>
                <div>
                  <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 500 }}>{text(b.description) ?? '医疗费用账单'}</div>
                  <div className="t-meta">金额：¥{text(b.amount) ?? '0.00'}</div>
                </div>
                <Button size="sm" variant="primary" disabled={payBill.isPending} onClick={() => payBill.mutate(Number(b.id))}>
                  {payBill.isPending ? '支付中…' : '余额支付'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  )
}

export { HeartPulse, Stethoscope }
