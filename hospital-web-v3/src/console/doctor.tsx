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
import {
  ChartPanel,
  ChartTabs,
  Dock,
  Outline,
  PatientBanner,
  Sheet,
  Spine,
  SpineToggle,
  Workspace
} from './shell'
import type { ChartTab, PatientFact } from './shell'
import { calendarDate, clockTime, isOn, msLabel, num, relTime, shortDate, text } from './format'
import { factLabel, urgencyLabel } from './labels'
import { useHotkeys, useNow } from './theme'
import type { OutlineItem } from './shell'

/* ============================================================================
   医生 · 病案控制台
   一条病案 = 一份可读文档。Agent 的结论不是一个侧栏，而是文档里的一段话，
   自带证据、可原地展开、可被采纳或驳回。
   ========================================================================== */

// 挂号状态枚举必须全量登记（后端：AWAITING_PAYMENT|PAID|DONE|CANCELLED|EXPIRED）。
// 漏一个就会把 AWAITING_PAYMENT 这种原文直接摆到医生面前。
const STATUS_LABEL: Record<string, string> = {
  AWAITING_PAYMENT: '待缴费',
  PAID: '待接诊',
  CHECKED_IN: '已签到',
  DONE: '已结诊',
  CANCELLED: '已取消',
  CANCEL: '已取消',
  EXPIRED: '已过期'
}

const recordEmpty = (v: unknown) => text(v) === undefined

export type CaseTab = 'chart' | 'evidence' | 'record' | 'orders'

export function DoctorConsole({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const now = useNow()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [spineOpen, setSpineOpen] = useState(false)
  const [traceOpen, setTraceOpen] = useState(false)
  const [tab, setTab] = useState<CaseTab>('chart')

  const registrations = useQuery({
    queryKey: ['doctor', 'registrations', 'console'],
    queryFn: () => api.get<Row[]>('/doctor/registrations'),
    refetchInterval: 20_000
  })

  /**
   * 医生站看的是「已经挂上号的人」：PAID（待接诊）与 DONE（已结诊）。
   * 待缴费 / 已取消 / 已过期属于服务台与患者端的动作，摆进候诊队列只会让医生去纠结算不算病人。
   */
  const rows = useMemo(
    () => (registrations.data ?? []).filter(row => ['PAID', 'DONE'].includes(text(row.status) ?? '')),
    [registrations.data]
  )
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

  const runId = text(active?.agent_run_id)
  const evidence = useAgentEvidence(runId, 'doctor')

  /* 右侧目录只列当前标签页里的段落——跨标签的锚点点了滚不到，是不能留的死链 */
  const outline: OutlineItem[] = useMemo(() => {
    const redTone = isOn(active?.red_flag) ? ('critical' as const) : ('signal' as const)
    if (tab === 'evidence') return [{ id: 'sec-agent', label: 'Agent 核验', tone: redTone }]
    if (tab === 'record') return [{ id: 'sec-record', label: '接诊记录', tone: 'verified' as const }]
    return [
      { id: 'sec-complaint', label: '主诉', tone: 'signal' },
      { id: 'sec-illness', label: '现病史' },
      { id: 'sec-facts', label: '患者事实' },
      { id: 'sec-history', label: '既往与过敏' }
    ]
  }, [active, tab])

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
      banner={
        active ? (
          <CaseBanner
            row={active}
            hasRun={Boolean(runId)}
            evidenceLoading={evidence.isLoading}
            evidence={evidence.data}
            onToggleSpine={toggleSpine}
          />
        ) : undefined
      }
      header={
        active ? (
          <ChartTabs tabs={caseTabs(active, Boolean(runId))} active={tab} onChange={key => setTab(key as CaseTab)} label="病案活动" />
        ) : undefined
      }
      spine={
        <Spine title="候诊队列" count={rows.length} mobileOpen={spineOpen} onMobileClose={() => setSpineOpen(false)}>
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
              const demo = [text(row.gender), num(row.age) !== undefined ? `${num(row.age)} 岁` : undefined]
                .filter(Boolean)
                .join(' · ')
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
                    {/* 性别年龄跟在姓名后；缺档案就不写「基础信息未记录」——六行都顶同一句占位语，
                        看起来像界面坏了，而不是档案确实没录 */}
                    {demo ? <span className="t-meta ghost" style={{ flex: 'none' }}>{demo}</span> : null}
                    <span className="cx-case-id">#{text(row.registration_id) ?? '—'}</span>
                  </div>
                  <div className="cx-case-line">
                    <span className="t-truncate">{text(row.department) ?? '未指定科室'}</span>
                    <span className="ghost" style={{ marginLeft: 'auto' }}>
                      {shortDate(row.work_date) ?? calendarDate(row.work_date) ?? ''} {text(row.period) === 'AM' ? '上午' : text(row.period) === 'PM' ? '下午' : text(row.period) ?? ''}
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
                tab={tab}
                evidence={evidence.data}
                evidenceLoading={evidence.isLoading}
                evidenceError={evidence.isError ? (evidence.error as Error)?.message : undefined}
                hasRun={Boolean(runId)}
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
  tab,
  evidence,
  evidenceLoading,
  evidenceError,
  hasRun,
  onOpenTrace
}: {
  row: Row
  tab: CaseTab
  evidence?: EvidenceView
  evidenceLoading: boolean
  evidenceError?: string
  hasRun: boolean
  onOpenTrace: () => void
}) {
  const status = text(row.status) ?? ''
  const redFlag = isOn(row.red_flag)
  const facts = Array.isArray(row.facts) ? (row.facts as Row[]) : []
  const chiefComplaint = text(row.chief_complaint)
  const locked = status === 'DONE'
  const allergy = text(row.allergic_history)

  return (
    <>
      <ChartPanel tabKey="chart" active={tab}>
              <div className="cx-main-inner">
                <Section id="sec-complaint" index="01" title="主诉">
                  {chiefComplaint ? (
                    <p className="cx-narrative">{chiefComplaint}</p>
                  ) : (
                    <InlineEmpty icon={<CircleDashed />} text="患者主诉尚未结构化。" hint="「接诊记录」里可以手工补录主诉。" />
                  )}
                  {text(row.reason) ? (
                    <p className="t-meta" style={{ marginTop: 'var(--s4)' }}>
                      分诊理由：{text(row.reason)}
                    </p>
                  ) : null}
                </Section>

                <Section id="sec-illness" index="02" title="现病史">
                  {recordEmpty(row.present_illness) ? (
                    <InlineEmpty icon={<CircleDashed />} text="本次就诊还没有记录现病史。" hint="在「接诊记录」里补充。" />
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
                    <table className="cx-grid">
                      <thead>
                        <tr>
                          <th scope="col" style={{ width: '32%' }}>项目</th>
                          <th scope="col">患者自述</th>
                          <th scope="col" style={{ width: 88 }}>状态</th>
                        </tr>
                      </thead>
                      <tbody>
                        {facts.map((fact, index) => {
                          const confirmed = text(fact.status) === 'CONFIRMED'
                          return (
                            <tr key={`${text(fact.fact_key)}-${index}`}>
                              <td>{factLabel(text(fact.fact_key))}</td>
                              <td>{text(fact.normalized_value) ?? text(fact.fact_value) ?? '—'}</td>
                              <td>
                                <span className="cx-cell-flag" data-tone={confirmed ? 'verified' : 'normal'}>
                                  {confirmed ? '已确认' : '待确认'}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </Section>

                <Section id="sec-history" index="04" title="既往与过敏">
                  <div className="cx-deep-grid">
                    <div>
                      <div className="cx-deep-block-title">既往史</div>
                      <div className="cx-section-body" style={{ fontSize: 'var(--fs-sm)' }}>
                        {text(row.past_history) ?? <span className="ghost">未记录</span>}
                      </div>
                    </div>
                    <div>
                      <div className="cx-deep-block-title">过敏史</div>
                      <div className="cx-section-body" style={{ fontSize: 'var(--fs-sm)', color: allergy ? 'var(--critical)' : undefined }}>
                        {allergy ?? <span className="ghost">未记录</span>}
                      </div>
                    </div>
                  </div>
                </Section>
              </div>
            </ChartPanel>

            <ChartPanel tabKey="evidence" active={tab}>
              <div className="cx-main-inner">
                <Section
                  id="sec-agent"
                  index="05"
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
                      <Micro style={{ marginTop: 'var(--s6)', marginBottom: 'var(--s3)' }}>逐项核验</Micro>
                      <RunClaims view={evidence} scope="CLINICAL" />
                      <p className="cx-help" style={{ marginTop: 'var(--s4)' }}>
                        以上是机器核验结果，不是诊断结论。诊断与处理意见必须在「接诊记录」里手工填写。
                      </p>
                    </>
                  ) : null}
                </Section>
              </div>
            </ChartPanel>

            <ChartPanel tabKey="record" active={tab}>
              <div className="cx-main-inner">
                <Section
                  id="sec-record"
                  index="06"
                  title="接诊记录"
                  aside={locked ? <Pill tone="verified" noDot>已归档</Pill> : <Pill tone="info" noDot>可编辑</Pill>}
                >
                  <RecordEditor row={row} locked={locked} initialChiefComplaint={chiefComplaint ?? ''} />
                </Section>
              </div>
            </ChartPanel>

            <ChartPanel tabKey="orders" active={tab}>
              <div className="cx-main-inner">
                <DoctorOrdersPanel reg={row} locked={locked} />
              </div>
            </ChartPanel>
    </>
  )
}

/** 患者上下文条的内容：身份、过敏、红旗、就诊四要素。 */
function CaseBanner({
  row,
  hasRun,
  evidenceLoading,
  evidence,
  onToggleSpine
}: {
  row: Row
  hasRun: boolean
  evidenceLoading: boolean
  evidence?: EvidenceView
  onToggleSpine: () => void
}) {
  const allergy = text(row.allergic_history)
  const urgency = text(row.urgency_level)
  const status = text(row.status) ?? ''
  const redFlag = isOn(row.red_flag)

  /* 患者条上只放「看错会出事」的三件事：过敏、红旗、紧迫度 */
  const flags: PatientFact[] = [
    { label: '过敏', value: allergy ?? '未记录', tone: allergy ? 'critical' : 'normal' }
  ]
  if (redFlag) flags.push({ label: '红旗', value: '命中', tone: 'critical' })
  if (urgency && urgency !== 'ROUTINE') flags.push({ label: '紧迫度', value: urgencyLabel(urgency), tone: 'caution' })

  const agentState: 'idle' | 'busy' | 'degraded' = evidence?.failure.kind === 'DEGRADED'
    ? 'degraded'
    : evidenceLoading
      ? 'busy'
      : 'idle'

  return (
    <PatientBanner
      name={text(row.patient_name) ?? '未命名患者'}
      subtitle={[
        text(row.gender),
        num(row.age) !== undefined ? `${num(row.age)} 岁` : undefined,
        `门诊号 ${text(row.registration_id) ?? '—'}`
      ]
        .filter(Boolean)
        .join(' · ')}
      flags={flags}
      facts={[
        { label: '科室', value: text(row.department) ?? '未指定' },
        { label: '就诊日期', value: calendarDate(row.work_date) ?? '未排期' },
        { label: '时段', value: periodLabel(row.period) },
        { label: '挂号状态', value: STATUS_LABEL[status] ?? status ?? '未知' },
        { label: '紧迫度', value: urgencyLabel(urgency) }
      ]}
      actions={
        <>
          <SpineToggle onClick={onToggleSpine} label="打开病案列表" />
          <AgentLine state={agentState}>{hasRun ? 'Agent 已核验' : '无 Agent 记录'}</AgentLine>
        </>
      }
    />
  )
}

function caseTabs(row: Row, hasRun: boolean): ChartTab[] {
  const facts = Array.isArray(row.facts) ? (row.facts as Row[]) : []
  return [
    { key: 'chart', label: '病历', badge: facts.length || undefined },
    { key: 'evidence', label: '智能依据', badge: hasRun ? undefined : '无', tone: hasRun ? undefined : 'critical' },
    { key: 'record', label: '接诊记录', badge: text(row.status) === 'DONE' ? '已归档' : '待填写' },
    { key: 'orders', label: '检查与处方' }
  ]
}

function periodLabel(value: unknown) {
  const raw = text(value)
  if (raw === 'AM') return '上午'
  if (raw === 'PM') return '下午'
  return raw ?? '未排期'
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
        <Field label="现病史" hint={!locked ? '起病、演变、伴随症状、已做处理' : undefined}>
          <TextArea
            rows={2}
            value={draft.present_illness}
            disabled={locked}
            onChange={event => update('present_illness', event.target.value)}
            placeholder="按时间顺序描述"
          />
        </Field>
        <Field label="辅助检查" hint={!locked ? '可引用上方 Agent 已核验的项目' : undefined}>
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
        <Field label="诊断" required={!locked} hint={!locked ? '必须由医生填写，Agent 不会代填' : undefined}>
          <TextArea
            rows={2}
            value={draft.diagnosis}
            disabled={locked}
            onChange={event => update('diagnosis', event.target.value)}
            placeholder="初步诊断"
            invalid={touched && !draft.diagnosis.trim()}
          />
        </Field>
        <Field label="处理意见" required={!locked} hint={!locked ? '处方、检查、随访安排' : undefined}>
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
      ) : Boolean(row.record_id) ? (
        <RecordAmendPanel recordId={Number(row.record_id)} />
      ) : null}
    </div>
  )
}

function RecordAmendPanel({ recordId }: { recordId: number }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [content, setContent] = useState('')
  const amend = useMutation({
    mutationFn: () => api.post('/doctor/record/amend', { recordId, reason: reason.trim(), content: content.trim() }),
    onSuccess: () => {
      toast.success('已追加病历更正说明')
      setReason('')
      setContent('')
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'registrations'] })
    },
    onError: err => toast.error((err as Error)?.message || '追加失败')
  })
  return (
    <div style={{ marginTop: 'var(--s6)', padding: 'var(--s5)', borderRadius: 'var(--r-sm)', border: '1px solid var(--line)', background: 'var(--surface-inset)', display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
      <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 550 }}>追加更正说明</div>
      <input className="cx-input" placeholder="更正原因（如：补充化验回报）" value={reason} onChange={e => setReason(e.target.value)} />
      <TextArea rows={2} placeholder="补充或更正说明正文" value={content} onChange={e => setContent(e.target.value)} />
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button size="sm" variant="primary" disabled={amend.isPending || !reason.trim() || !content.trim()} onClick={() => amend.mutate()}>
          {amend.isPending ? '提交中…' : '追加更正说明'}
        </Button>
      </div>
    </div>
  )
}

function DoctorOrdersPanel({ reg, locked }: { reg: Row; locked: boolean }) {
  const queryClient = useQueryClient()
  const regId = num(reg.registration_id)
  const [examName, setExamName] = useState('')
  const [examFee, setExamFee] = useState('120.00')
  const [drugQuery, setDrugQuery] = useState('')
  const [selectedDrug, setSelectedDrug] = useState<Row | null>(null)
  const [dosage, setDosage] = useState('1片')
  const [frequency, setFrequency] = useState('每日3次')
  const [days, setDays] = useState('3')

  const exams = useQuery({
    queryKey: ['doctor', 'exams', 'console', regId],
    enabled: Boolean(regId),
    queryFn: () => api.get<Row[]>('/doctor/exam-orders', { registrationId: regId })
  })
  const rxList = useQuery({
    queryKey: ['doctor', 'rx', 'console', regId],
    enabled: Boolean(regId),
    queryFn: () => api.get<Row[]>('/doctor/prescriptions', { registrationId: regId })
  })
  const drugs = useQuery({
    queryKey: ['doctor', 'drugs', 'console', drugQuery],
    queryFn: () => api.get<Row[]>('/doctor/drugs', { q: drugQuery.trim() })
  })

  const orderExam = useMutation({
    mutationFn: () =>
      api.post('/doctor/exam/order', {
        registrationId: regId,
        patientId: num(reg.patient_id),
        itemName: examName.trim(),
        fee: Number(examFee) || 120
      }),
    onSuccess: () => {
      toast.success('已开立检查项目')
      setExamName('')
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'exams', 'console', regId] })
    },
    onError: err => toast.error((err as Error)?.message || '检查开立失败')
  })

  const issueRx = useMutation({
    mutationFn: () =>
      api.post('/doctor/prescription', {
        registrationId: regId,
        patientId: num(reg.patient_id),
        items: [
          {
            drugCode: text(selectedDrug?.code),
            drugName: text(selectedDrug?.name),
            dosage,
            frequency,
            days: Number(days) || 3,
            quantity: 1,
            unitPrice: Number(selectedDrug?.price) || 18
          }
        ]
      }),
    onSuccess: () => {
      toast.success('已开具处方')
      setSelectedDrug(null)
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'rx', 'console', regId] })
    },
    onError: err => toast.error((err as Error)?.message || '处方开具失败（可能触发过敏拦截）')
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s7)' }}>
      <Section id="sec-exams" index="01" title="检验与检查开立">
        {!locked && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s3)', marginBottom: 'var(--s4)' }}>
            <input className="cx-input" style={{ flex: '2 1 220px' }} placeholder="检查项目（如：血常规、胸部CT、十二导联心电图）" value={examName} onChange={e => setExamName(e.target.value)} />
            <input className="cx-input" style={{ flex: '0 0 110px' }} placeholder="费用" value={examFee} onChange={e => setExamFee(e.target.value)} />
            <Button size="sm" variant="primary" disabled={orderExam.isPending || !examName.trim()} onClick={() => orderExam.mutate()}>
              {orderExam.isPending ? '开立中…' : '开立检查'}
            </Button>
          </div>
        )}
        {(exams.data ?? []).length === 0 ? (
          <Empty icon={<ClipboardCheck />} title="暂无检查项目" desc="当前就诊暂未开立检查单。" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
            {(exams.data ?? []).map(ex => (
              <div key={String(ex.id)} style={{ padding: 'var(--s3) var(--s4)', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong style={{ fontSize: 'var(--fs-sm)' }}>{text(ex.item_name) ?? '检查项'}</strong>
                  {text(ex.result_text) && <div className="t-meta" style={{ marginTop: 2 }}>{text(ex.result_text)}</div>}
                </div>
                <Pill tone={text(ex.status) === 'RESULT_READY' ? 'verified' : 'caution'} noDot>{text(ex.status) === 'RESULT_READY' ? '结果已出' : '已开立'}</Pill>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section id="sec-rx" index="02" title="药品处方（含过敏交叉拦截）">
        {!locked && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)', marginBottom: 'var(--s4)', padding: 'var(--s4)', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', background: 'var(--surface-inset)' }}>
            <input className="cx-input" placeholder="检索院内药品目录（如：氨溴索、奥美拉唑、阿莫西林）" value={drugQuery} onChange={e => setDrugQuery(e.target.value)} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s2)', maxHeight: 110, overflowY: 'auto' }}>
              {(drugs.data ?? []).slice(0, 12).map(d => (
                <Button key={String(d.id)} size="sm" variant={num(selectedDrug?.id) === num(d.id) ? 'primary' : 'ghost'} onClick={() => setSelectedDrug(d)}>
                  {text(d.name)} ({text(d.spec)})
                </Button>
              ))}
            </div>
            {selectedDrug && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s2)', alignItems: 'center' }}>
                <input className="cx-input" style={{ width: 100 }} value={dosage} onChange={e => setDosage(e.target.value)} placeholder="单次用量" />
                <input className="cx-input" style={{ width: 110 }} value={frequency} onChange={e => setFrequency(e.target.value)} placeholder="频次" />
                <input className="cx-input" style={{ width: 80 }} value={days} onChange={e => setDays(e.target.value)} placeholder="天数" />
                <Button size="sm" variant="primary" disabled={issueRx.isPending} onClick={() => issueRx.mutate()}>
                  {issueRx.isPending ? '开方中…' : `开具 ${text(selectedDrug.name)}`}
                </Button>
              </div>
            )}
          </div>
        )}
        {(rxList.data ?? []).length === 0 ? (
          <Empty icon={<FileText />} title="暂无处方记录" desc="当前就诊暂未开具药品处方。" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
            {(rxList.data ?? []).map(rx => (
              <div key={String(rx.id)} style={{ padding: 'var(--s3) var(--s4)', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong style={{ fontSize: 'var(--fs-sm)' }}>处方 #{String(rx.id)} · ¥{text(rx.total_amount) ?? '0.00'}</strong>
                  <Pill tone="verified" noDot>{text(rx.status) === 'DISPENSED' ? '已发药' : '已开立'}</Pill>
                </div>
                <div className="t-meta">
                  {(Array.isArray(rx.items) ? (rx.items as Row[]) : []).map(it => `${text(it.drug_name)} ${text(it.dosage)} ${text(it.frequency)}`).join('；') || text(rx.note) || '按医嘱服用'}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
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
