import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  ClipboardCheck,
  FileText,
  Flag,
  Printer,
  Save,
  Stethoscope,
  UserRound
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import type { Row, User } from '../lib/types'
import { useAgentEvidence } from '../domain/evidence'
import type { EvidenceView } from '../app/evidence/types'
import {
  AgentLine,
  Button,
  ConfidenceDots,
  Empty,
  ErrorState,
  Field,
  Key,
  Loading,
  Micro,
  Pill,
  Section,
  Spinner,
  TextArea
} from './primitives'
import { ConclusionClaim, FailureNotice, RunClaims } from './evidence'
import { Dock, Outline, Sheet, Spine, SpineToggle, Workspace } from './shell'
import { calendarDate, clockTime, isOn, msLabel, num, relTime, text } from './format'
import { factLabel, urgencyLabel } from './labels'
import { useHotkeys, useNow } from './theme'
import type { OutlineItem } from './shell'

/* ============================================================================
   医生 · 病案控制台
   一条病案 = 一份可读文档。Agent 的结论不是一个侧栏，而是文档里的一段话，
   自带证据、可原地展开、可被采纳或驳回。
   ========================================================================== */

const STATUS_LABEL: Record<string, string> = {
  PAID: '待接诊',
  DONE: '已结诊',
  CANCEL: '已取消'
}

const recordEmpty = (v: unknown) => text(v) === undefined

export function DoctorConsole({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const now = useNow()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [spineOpen, setSpineOpen] = useState(false)
  const [traceOpen, setTraceOpen] = useState(false)

  const registrations = useQuery({
    queryKey: ['doctor', 'registrations', 'console'],
    queryFn: () => api.get<Row[]>('/doctor/registrations'),
    refetchInterval: 20_000
  })

  const rows = registrations.data ?? []
  const active = useMemo(
    () => rows.find(row => num(row.registration_id) === selectedId) ?? null,
    [rows, selectedId]
  )

  useEffect(() => {
    if (active || !rows.length) return
    const first = rows.find(row => text(row.status) === 'PAID') ?? rows[0]
    const id = num(first.registration_id)
    if (id !== undefined) setSelectedId(id)
  }, [active, rows])

  const move = useCallback(
    (delta: number) => {
      if (!rows.length) return
      const index = rows.findIndex(row => num(row.registration_id) === selectedId)
      const next = Math.min(Math.max(index + delta, 0), rows.length - 1)
      const id = num(rows[next]?.registration_id)
      if (id !== undefined) setSelectedId(id)
    },
    [rows, selectedId]
  )

  const pending = rows.filter(row => text(row.status) === 'PAID').length
  const runId = text(active?.agent_run_id)
  const evidence = useAgentEvidence(runId, 'doctor')

  const outline: OutlineItem[] = useMemo(
    () => [
      { id: 'sec-complaint', label: '主诉', tone: 'signal' },
      { id: 'sec-illness', label: '现病史' },
      { id: 'sec-facts', label: '患者事实' },
      { id: 'sec-agent', label: 'Agent 核验', tone: isOn(active?.red_flag) ? 'critical' : 'signal' },
      { id: 'sec-history', label: '既往与过敏' },
      { id: 'sec-record', label: '接诊记录', tone: 'verified' }
    ],
    [active]
  )

  useHotkeys(
    useMemo(
      () => ({
        j: () => move(1),
        k: () => move(-1),
        t: () => setTraceOpen(true)
      }),
      [move]
    )
  )

  const toggleSpine = () => setSpineOpen(v => !v)

  return (
    <Workspace
      spine={
        <Spine title="今日接诊" count={pending} mobileOpen={spineOpen} onMobileClose={() => setSpineOpen(false)}>
          {registrations.isLoading ? (
            <Loading label="正在加载接诊列表" rows={5} />
          ) : registrations.isError ? (
            <ErrorState
              message={(registrations.error as Error)?.message ?? '未知错误'}
              onRetry={() => void registrations.refetch()}
            />
          ) : rows.length === 0 ? (
            <Empty
              icon={<Stethoscope />}
              title="今天还没有分到你这里的挂号"
              desc="患者完成挂号并签到后，病案会自动出现在这里。"
            />
          ) : (
            rows.map(row => {
              const id = num(row.registration_id)
              const status = text(row.status) ?? ''
              const isActive = id === selectedId
              const redFlag = isOn(row.red_flag)
              const urgency = text(row.urgency_level)
              return (
                <button
                  key={String(id)}
                  type="button"
                  className="cx-case"
                  data-active={isActive ? 'true' : 'false'}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => {
                    if (id !== undefined) setSelectedId(id)
                    setSpineOpen(false)
                  }}
                >
                  <div className="cx-case-top">
                    <span className="cx-case-name t-truncate">{text(row.patient_name) ?? '未命名患者'}</span>
                    <span className="cx-case-id">#{text(row.registration_id) ?? '—'}</span>
                  </div>
                  <div className="cx-case-line">
                    <span className="t-truncate">
                      {[text(row.gender), num(row.age) !== undefined ? `${num(row.age)} 岁` : undefined]
                        .filter(Boolean)
                        .join(' · ') || '基础信息未记录'}
                    </span>
                  </div>
                  <div className="cx-case-line">
                    <span className="t-truncate">{text(row.department) ?? '未指定科室'}</span>
                    <span className="ghost" style={{ marginLeft: 'auto' }}>
                      {clockTime(row.work_date) ?? calendarDate(row.work_date) ?? ''} {text(row.period) === 'AM' ? '上午' : text(row.period) === 'PM' ? '下午' : text(row.period) ?? ''}
                    </span>
                  </div>
                  <div className="cx-case-flags">
                    <Pill tone={status === 'DONE' ? 'verified' : status === 'PAID' ? 'caution' : 'neutral'} noDot>
                      {STATUS_LABEL[status] ?? status ?? '未知'}
                    </Pill>
                    {redFlag ? (
                      <Pill tone="critical" noDot>
                        <Flag style={{ width: 8, height: 8 }} aria-hidden="true" />
                        红旗
                      </Pill>
                    ) : null}
                    {urgency && urgency !== 'ROUTINE' ? <Pill tone="caution" noDot>{urgencyLabel(urgency)}</Pill> : null}
                    {text(row.record_status) === 'DRAFT' ? <Pill tone="info" noDot>草稿</Pill> : null}
                  </div>
                </button>
              )
            })
          )}
        </Spine>
      }
      outline={rows.length ? <Outline items={outline} /> : undefined}
      dock={
        active ? (
          <CaseDock
            active={active}
            evidence={evidence.data}
            onOpenTrace={() => setTraceOpen(true)}
            onRefresh={() => {
              void queryClient.invalidateQueries({ queryKey: ['doctor', 'registrations', 'console'] })
              if (runId) void evidence.refetch()
            }}
            now={now}
          />
        ) : undefined
      }
      main={
        <>
          <div className="cx-main-inner">
            {!active ? (
              <Empty
                icon={<FileText />}
                title="选一条病案开始"
                desc="左侧是按就诊时间排好的今日病案。选一条即可在同一屏读完主诉、事实、Agent 核验并写下诊断。"
              />
            ) : (
              <CaseBody
                key={String(active.registration_id)}
                row={active}
                evidence={evidence.data}
                evidenceLoading={evidence.isLoading}
                evidenceError={evidence.isError ? (evidence.error as Error)?.message : undefined}
                hasRun={Boolean(runId)}
                onToggleSpine={toggleSpine}
                onOpenTrace={() => setTraceOpen(true)}
              />
            )}
          </div>
          {active ? (
            <Sheet
              open={traceOpen}
              onOpenChange={setTraceOpen}
              title="Agent 执行追踪"
              footer={<span className="cx-help">追踪面板只读，不改变病案状态</span>}
            >
              <TraceBody evidence={evidence.data} runId={runId} loading={evidence.isLoading} />
            </Sheet>
          ) : null}
        </>
      }
    />
  )
}

/* ------------------------------------------------------------- 病案正文 */

function CaseBody({
  row,
  evidence,
  evidenceLoading,
  evidenceError,
  hasRun,
  onToggleSpine,
  onOpenTrace
}: {
  row: Row
  evidence?: EvidenceView
  evidenceLoading: boolean
  evidenceError?: string
  hasRun: boolean
  onToggleSpine: () => void
  onOpenTrace: () => void
}) {
  const status = text(row.status) ?? ''
  const redFlag = isOn(row.red_flag)
  const facts = Array.isArray(row.facts) ? (row.facts as Row[]) : []
  const chiefComplaint = text(row.chief_complaint)
  const locked = status === 'DONE'

  const agentState: 'idle' | 'busy' | 'degraded' = evidence?.failure.kind === 'DEGRADED'
    ? 'degraded'
    : evidenceLoading
      ? 'busy'
      : 'idle'

  return (
    <>
      <header className="cx-case-head">
        <div className="cx-case-eyebrow">
          <SpineToggle onClick={onToggleSpine} label="打开病案列表" />
          <Pill tone={status === 'DONE' ? 'verified' : 'caution'} noDot>
            {STATUS_LABEL[status] ?? status ?? '状态未知'}
          </Pill>
          <Pill tone="neutral" variant="outline" noDot>{text(row.department) ?? '未指定科室'}</Pill>
          {redFlag ? <Pill tone="critical" noDot>红旗命中</Pill> : null}
          <span className="t-meta" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 'var(--s3)' }}>
            <AgentLine state={agentState}>{hasRun ? 'Agent 已核验本次病案' : '本次病案无 Agent 记录'}</AgentLine>
          </span>
        </div>

        <h1 className="cx-case-h1">
          {text(row.patient_name) ?? '未命名患者'}
          <span className="cx-case-h1-sub">
            {[text(row.gender), num(row.age) !== undefined ? `${num(row.age)} 岁` : undefined, `门诊号 ${text(row.registration_id) ?? '—'}`]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </h1>

        <div className="cx-vitals">
          <Vital label="挂号状态" value={STATUS_LABEL[status] ?? status ?? '未知'} />
          <Vital label="就诊日期" value={calendarDate(row.work_date) ?? '未排期'} />
          <Vital label="时段" value={periodLabel(row.period)} />
          <Vital
            label="紧迫度"
            value={urgencyLabel(text(row.urgency_level))}
            tone={text(row.urgency_level) && text(row.urgency_level) !== 'ROUTINE' ? 'caution' : undefined}
          />
          <Vital
            label="红旗"
            value={redFlag ? '命中' : '未命中'}
            tone={redFlag ? 'critical' : undefined}
          />
        </div>
      </header>

      <Section id="sec-complaint" index="01" title="主诉">
        {chiefComplaint ? (
          <p className="cx-narrative">{chiefComplaint}</p>
        ) : (
          <InlineEmpty icon={<CircleDashed />} text="患者主诉尚未结构化。" hint="下方第 06 节可以手工补录主诉。" />
        )}
        {text(row.reason) ? (
          <p className="t-meta" style={{ marginTop: 'var(--s5)' }}>
            分诊理由：{text(row.reason)}
          </p>
        ) : null}
      </Section>

      <Section id="sec-illness" index="02" title="现病史">
        {recordEmpty(row.present_illness) ? (
          <InlineEmpty icon={<CircleDashed />} text="本次就诊还没有记录现病史。" hint="在 06 接诊记录里补充。" />
        ) : (
          <p className="cx-narrative" style={{ fontSize: 'var(--fs-base)' }}>{text(row.present_illness)}</p>
        )}
      </Section>

      <Section
        id="sec-facts"
        index="03"
        title="患者事实"
        aside={<span className="t-meta">{facts.length ? `${facts.length} 条` : '无'}</span>}
      >
        {facts.length === 0 ? (
          <InlineEmpty icon={<CircleDashed />} text="没有抽取到结构化事实。" hint="没有事实不等于没有问题，请直接询问患者。" />
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s3)' }}>
            {facts.map((fact, index) => {
              const confirmed = text(fact.status) === 'CONFIRMED'
              return (
                <span
                  key={`${text(fact.fact_key)}-${index}`}
                  className="cx-pill"
                  data-tone={confirmed ? 'verified' : undefined}
                  data-variant={confirmed ? undefined : 'outline'}
                  title={text(fact.fact_value) ?? ''}
                  style={{ height: 26, padding: '0 10px', fontSize: 'var(--fs-xs)', fontWeight: 500 }}
                >
                  <span className="faint" style={{ fontWeight: 400 }}>
                    {factLabel(text(fact.fact_key))}
                  </span>
                  {text(fact.normalized_value) ?? text(fact.fact_value) ?? '—'}
                </span>
              )
            })}
          </div>
        )}
      </Section>

      <Section
        id="sec-agent"
        index="04"
        title="Agent 核验"
        aside={
          <button type="button" className="cx-btn" data-size="sm" data-variant="quiet" onClick={onOpenTrace}>
            执行追踪
            <Key>T</Key>
          </button>
        }
      >
        {!hasRun ? (
          <InlineEmpty
            icon={<AlertTriangle />}
            text="这条病案没有关联的 Agent 运行记录。"
            hint="不代表「Agent 判断正常」，只代表本次没有任何机器核验可供参考。"
          />
        ) : evidenceLoading ? (
          <Loading label="正在取 Agent 证据" rows={2} />
        ) : evidenceError ? (
          <InlineEmpty icon={<AlertTriangle />} text="证据接口没有返回。" hint={evidenceError} />
        ) : evidence ? (
          <>
            <FailureNotice view={evidence} />
            <div style={{ marginTop: evidence.failure.kind === 'OK' ? 0 : 'var(--s5)' }}>
              <ConclusionClaim view={evidence} />
            </div>
            <Micro style={{ marginTop: 'var(--s7)', marginBottom: 'var(--s4)' }}>逐项核验</Micro>
            <RunClaims view={evidence} scope="CLINICAL" />
            <p className="cx-help" style={{ marginTop: 'var(--s5)' }}>
              以上是机器核验结果，不是诊断结论。诊断与处理意见必须由本节 06 手工填写。
            </p>
          </>
        ) : null}
      </Section>

      <Section id="sec-history" index="05" title="既往与过敏">
        <div className="cx-deep-grid">
          <div>
            <div className="cx-deep-block-title">既往史</div>
            <div className="cx-section-body" style={{ fontSize: 'var(--fs-sm)' }}>
              {text(row.past_history) ?? <span className="ghost">未记录</span>}
            </div>
          </div>
          <div>
            <div className="cx-deep-block-title">过敏史</div>
            <div className="cx-section-body" style={{ fontSize: 'var(--fs-sm)' }}>
              {text(row.allergic_history) ?? <span className="ghost">未记录</span>}
            </div>
          </div>
        </div>
      </Section>

      <Section id="sec-record" index="06" title="接诊记录" aside={locked ? <Pill tone="verified" noDot>已归档</Pill> : <Pill tone="info" noDot>可编辑</Pill>}>
        <RecordEditor row={row} locked={locked} initialChiefComplaint={chiefComplaint ?? ''} />
      </Section>
    </>
  )
}

function periodLabel(value: unknown) {
  const raw = text(value)
  if (raw === 'AM') return '上午'
  if (raw === 'PM') return '下午'
  return raw ?? '未排期'
}

function Vital({ label, value, tone }: { label: string; value: string; tone?: 'critical' | 'caution' }) {
  return (
    <div className="cx-vital" data-tone={tone}>
      <div className="cx-vital-label">{label}</div>
      <div className="cx-vital-value">{value}</div>
    </div>
  )
}

function InlineEmpty({ icon, text: message, hint }: { icon: React.ReactNode; text: string; hint?: string }) {
  return (
    <div
      style={{
        display: 'flex',
        gap: 'var(--s4)',
        alignItems: 'flex-start',
        padding: 'var(--s5)',
        borderRadius: 'var(--r-sm)',
        border: '1px dashed var(--line-strong)',
        background: 'var(--surface-inset)',
        maxWidth: 'var(--w-reading)'
      }}
    >
      <span style={{ color: 'var(--ink-tertiary)', marginTop: 1, display: 'flex' }} aria-hidden="true">
        {icon}
      </span>
      <div>
        <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-secondary)' }}>{message}</div>
        {hint ? <div className="cx-help" style={{ marginTop: 2 }}>{hint}</div> : null}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- 病历编辑 */

function RecordEditor({
  row,
  locked,
  initialChiefComplaint
}: {
  row: Row
  locked: boolean
  initialChiefComplaint: string
}) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState({
    chief_complaint: initialChiefComplaint || text(row.chief_complaint) || '',
    present_illness: text(row.present_illness) ?? '',
    assistant_exam: text(row.assistant_exam) ?? '',
    diagnosis: text(row.diagnosis) ?? '',
    treatment: text(row.treatment) ?? ''
  })
  const [touched, setTouched] = useState(false)

  const dirty =
    draft.chief_complaint !== (text(row.chief_complaint) ?? '') ||
    draft.present_illness !== (text(row.present_illness) ?? '') ||
    draft.assistant_exam !== (text(row.assistant_exam) ?? '') ||
    draft.diagnosis !== (text(row.diagnosis) ?? '') ||
    draft.treatment !== (text(row.treatment) ?? '')

  const save = useMutation({
    mutationFn: () =>
      api.post('/doctor/record/save', {
        id: num(row.record_id) ?? undefined,
        registration_id: num(row.registration_id),
        patient_id: num(row.patient_id),
        chief_complaint: draft.chief_complaint.trim(),
        present_illness: draft.present_illness.trim(),
        past_history: text(row.past_history) ?? '',
        allergy_history: text(row.allergic_history) ?? '',
        assistant_exam: draft.assistant_exam.trim(),
        diagnosis: draft.diagnosis.trim(),
        treatment: draft.treatment.trim()
      }),
    onSuccess: () => {
      toast.success('病历草稿已保存')
      setTouched(true)
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'registrations', 'console'] })
    },
    onError: error => toast.error((error as Error)?.message || '保存失败')
  })

  const update = (key: keyof typeof draft, value: string) => setDraft(prev => ({ ...prev, [key]: value }))

  return (
    <div>
      {locked ? (
        <div className="cx-ribbon" data-kind="STALE" style={{ marginBottom: 'var(--s5)' }}>
          <span className="cx-ribbon-icon" aria-hidden="true"><CheckCircle2 /></span>
          <div>
            <div className="cx-ribbon-title">本次接诊已归档</div>
            <div>归档病历只读。需要更正时使用「追加更正说明」，原始正文不可覆盖。</div>
          </div>
        </div>
      ) : null}

      <div className="cx-deep-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(258px, 1fr))' }}>
        <Field label="主诉" required>
          <TextArea
            rows={2}
            value={draft.chief_complaint}
            disabled={locked}
            onChange={event => update('chief_complaint', event.target.value)}
            placeholder="用患者自己的说法记录主要症状与持续时间"
          />
        </Field>
        <Field label="现病史" hint="起病、演变、伴随症状、已做处理">
          <TextArea
            rows={2}
            value={draft.present_illness}
            disabled={locked}
            onChange={event => update('present_illness', event.target.value)}
            placeholder="按时间顺序描述"
          />
        </Field>
        <Field label="辅助检查" hint="可引用上方 Agent 已核验的项目">
          <TextArea
            rows={2}
            value={draft.assistant_exam}
            disabled={locked}
            onChange={event => update('assistant_exam', event.target.value)}
            placeholder="体格检查、检验、影像结果"
          />
        </Field>
      </div>

      <div style={{ height: 1, background: 'var(--line)', margin: 'var(--s6) 0' }} />

      <div className="cx-deep-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(258px, 1fr))' }}>
        <Field label="诊断" required hint="必须由医生填写，Agent 不会代填">
          <TextArea
            rows={2}
            value={draft.diagnosis}
            disabled={locked}
            onChange={event => update('diagnosis', event.target.value)}
            placeholder="初步诊断"
            invalid={touched && !draft.diagnosis.trim()}
          />
        </Field>
        <Field label="处理意见" required hint="处方、检查、随访安排">
          <TextArea
            rows={2}
            value={draft.treatment}
            disabled={locked}
            onChange={event => update('treatment', event.target.value)}
            placeholder="处置与随访"
            invalid={touched && !draft.treatment.trim()}
          />
        </Field>
      </div>

      {!locked ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s4)', marginTop: 'var(--s5)' }}>
          <Button
            variant="primary"
            size="sm"
            icon={save.isPending ? <Spinner /> : <Save />}
            disabled={save.isPending || !dirty}
            onClick={() => { setTouched(true); save.mutate() }}
          >
            保存草稿
          </Button>
          <span className="cx-help">
            {dirty ? '有未保存的改动' : '与最近一次保存一致'}
          </span>
          {touched && (!draft.diagnosis.trim() || !draft.treatment.trim()) ? (
            <span className="cx-error" role="alert">
              <AlertTriangle style={{ width: 12, height: 12 }} aria-hidden="true" />
              诊断与处理意见都填好才能完成接诊
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/* ---------------------------------------------------------------- 动作坞 */

function CaseDock({
  active,
  evidence,
  onOpenTrace,
  onRefresh,
  now
}: {
  active: Row
  evidence?: EvidenceView
  onOpenTrace: () => void
  onRefresh: () => void
  now: number
}) {
  const queryClient = useQueryClient()
  const locked = text(active.status) === 'DONE'

  const finish = useMutation({
    mutationFn: () => api.post('/doctor/registration/done', undefined, { registrationId: num(active.registration_id) }),
    onSuccess: () => {
      toast.success('接诊已完成，病历已归档')
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'registrations', 'console'] })
    },
    onError: error => toast.error((error as Error)?.message || '完成接诊失败')
  })

  const stamp = relTime(evidence?.updatedAt, now)

  return (
    <Dock
      hints={[
        { key: 'J/K', label: '切换病案' },
        { key: 'T', label: '追踪' },
        { key: 'P', label: '打印' }
      ]}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s4)', minWidth: 0 }}>
        <span className="t-meta t-truncate" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s3)' }}>
          <UserRound style={{ width: 12, height: 12 }} aria-hidden="true" />
          {text(active.patient_name) ?? '未命名患者'}
          <span className="ghost">·</span>
          #{text(active.registration_id) ?? '—'}
        </span>
        {evidence ? (
          <>
            <span className="ghost">|</span>
            <ConfidenceDots tier={evidence ? tierOf(evidence) : 'none'} showLabel />
            <span className="ghost">|</span>
            <span className="t-meta">证据 {stamp ?? '时间未知'}</span>
          </>
        ) : null}
      </div>

      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 'var(--s3)' }}>
        <Button size="sm" variant="quiet" icon={<Printer />} onClick={() => window.print()}>
          打印
        </Button>
        <Button size="sm" variant="ghost" icon={<ClipboardCheck />} onClick={onOpenTrace}>
          追踪
        </Button>
        <Button size="sm" variant="ghost" onClick={onRefresh}>
          刷新
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon={finish.isPending ? <Spinner /> : <CheckCircle2 />}
          disabled={locked || finish.isPending}
          onClick={() => finish.mutate()}
          title={locked ? '本次接诊已归档' : '提交病历并结束本次接诊'}
        >
          {locked ? '已结诊' : '完成接诊'}
        </Button>
      </div>
    </Dock>
  )
}

function tierOf(view: EvidenceView) {
  const n = [view.confidence.redFlag, view.confidence.tool, view.confidence.knowledge, view.confidence.slot].filter(Boolean).length
  if (n === 4) return 'high' as const
  if (n >= 2) return 'mid' as const
  return 'low' as const
}

/* ---------------------------------------------------------------- 追踪 */

function TraceBody({
  evidence,
  runId,
  loading
}: {
  evidence?: EvidenceView
  runId?: string | null
  loading: boolean
}) {
  if (!runId) {
    return <Empty icon={<CalendarClock />} title="没有可追踪的运行" desc="这条病案没有关联的 agent_run 记录。" />
  }
  if (loading) return <Loading label="正在加载执行追踪" rows={4} />
  if (!evidence) return <Empty icon={<CalendarClock />} title="追踪不可用" desc="接口没有返回本次运行的步骤。" />

  const total = evidence.steps.reduce((sum, step) => sum + step.costMs, 0)
  const max = Math.max(...evidence.steps.map(step => step.costMs), 1)
  let cursor = 0

  return (
    <div>
      <div className="cx-metrics" style={{ marginBottom: 'var(--s6)' }}>
        <div className="cx-metric">
          <div className="cx-metric-label">步骤</div>
          <div className="cx-metric-value">{evidence.steps.length}</div>
        </div>
        <div className="cx-metric">
          <div className="cx-metric-label">总耗时</div>
          <div className="cx-metric-value">{total >= 1000 ? `${(total / 1000).toFixed(1)}s` : `${Math.round(total)}ms`}</div>
        </div>
        <div className="cx-metric">
          <div className="cx-metric-label">失败步骤</div>
          <div className="cx-metric-value" style={{ color: evidence.steps.some(s => s.status === 'FAILED') ? 'var(--critical)' : 'inherit' }}>
            {evidence.steps.filter(s => s.status === 'FAILED').length}
          </div>
        </div>
      </div>

      <Micro style={{ marginBottom: 'var(--s4)' }}>时间占比</Micro>
      <div className="cx-waterfall">
        {evidence.steps.map(step => {
          const offset = (cursor / Math.max(total, 1)) * 100
          cursor += step.costMs
          const width = (step.costMs / Math.max(total, 1)) * 100
          return (
            <div className="cx-wf-row" key={step.id}>
              <span className="t-truncate" style={{ color: step.status === 'FAILED' ? 'var(--critical)' : 'var(--ink-secondary)' }}>
                {String(step.index).padStart(2, '0')} {step.title}
              </span>
              <span className="cx-wf-track" aria-hidden="true">
                <span
                  className="cx-wf-bar"
                  data-failed={step.status === 'FAILED' ? 'true' : undefined}
                  style={{
                    left: `${offset}%`,
                    width: `${Math.max(width, (step.costMs / max) * 2)}%`
                  }}
                />
              </span>
              <span className="cx-step-cost" style={{ textAlign: 'right' }}>
                {step.costMs >= 1000 ? `${(step.costMs / 1000).toFixed(1)}s` : `${Math.round(step.costMs)}ms`}
              </span>
            </div>
          )
        })}
      </div>

      <div style={{ marginTop: 'var(--s7)' }}>
        <Micro style={{ marginBottom: 'var(--s4)' }}>步骤明细</Micro>
        <div className="cx-steps">
          {evidence.steps.map(step => (
            <div className="cx-step" key={step.id} data-failed={step.status === 'FAILED' ? 'true' : undefined}>
              <span className="cx-step-idx">{String(step.index).padStart(2, '0')}</span>
              {/* 用 title 而不是 summary：summary 已含「耗时 N ms」，右列再显示一次就重复了 */}
              <span className="cx-step-title">{step.title}</span>
              <span className="cx-step-state" data-failed={step.status === 'FAILED' ? 'true' : undefined}>
                {step.status === 'FAILED' ? '未通过，等待人工确认' : '已完成'}
              </span>
              <span className="cx-step-cost">{msLabel(step.costMs) ?? '—'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
