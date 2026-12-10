import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { BookOpenCheck, CheckCircle2, FileCheck2, Link2, Search, ShieldCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import type { Row, User } from '../lib/types'
import {
  Button,
  Empty,
  ErrorState,
  Field,
  Loading,
  Micro,
  Metric,
  Pill,
  Section,
  Select,
  Spinner,
  TextArea,
  TextInput
} from './primitives'
import { Outline, Workspace } from './shell'
import { isOn, num, relTime, text } from './format'
import { reviewStatusLabel } from './labels'
import { useNow } from './theme'

/* ============================================================================
   临床治理 · 复核台
   三种模式共用一套骨架：规则 / 知识来源 / 质量回看。
   这里的原则是「只让可追溯的东西进入临床链路」，所以每条记录都带来源与审核态。
   ========================================================================== */

export type GovernanceMode = 'rules' | 'evidence' | 'quality'

const MODE_META: Record<GovernanceMode, { title: string; desc: string }> = {
  rules: {
    title: '风险规则与症状',
    desc: '红旗规则负责安全拦截，症状标签负责结构化描述，映射只提供候选路径。'
  },
  evidence: {
    title: '知识来源审核',
    desc: '只有来源可追溯且已审核的知识，才会进入 Agent 的循证检索链路。'
  },
  quality: {
    title: '质量回看',
    desc: '看 Agent 是否在风险、不确定与缺失事实处停在正确的人工边界。'
  }
}

/** 一个工作面、三种视图：切换只换路由，不换骨架。 */
const MODES: Array<{ key: GovernanceMode; label: string }> = [
  { key: 'rules', label: '风险规则' },
  { key: 'evidence', label: '知识来源' },
  { key: 'quality', label: '质量回看' }
]

const REVIEW_LABEL: Record<string, string> = {
  PENDING_REVIEW: '待来源审核',
  SOURCE_VERIFIED: '来源已核验',
  CLINICIAN_APPROVED: '临床已批准',
  RETIRED: '已停用'
}

const reviewTone = (value: unknown): 'critical' | 'caution' | 'verified' | 'info' | 'neutral' => {
  const v = text(value)
  if (v === 'CLINICIAN_APPROVED') return 'verified'
  if (v === 'SOURCE_VERIFIED') return 'info'
  if (v === 'PENDING_REVIEW') return 'caution'
  if (v === 'RETIRED') return 'critical'
  return 'neutral'
}

export function GovernanceConsole({ user, mode }: { user: User; mode: GovernanceMode }) {
  const now = useNow()
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: ['clinical', mode, 'console'],
    queryFn: () => api.get<Row>(`/clinical/${mode}`)
  })

  const data = query.data ?? {}

  const outline = useMemo(() => {
    if (mode === 'rules') {
      return [
        { id: 'gv-redflag', label: '红旗规则', tone: 'critical' as const },
        { id: 'gv-symptoms', label: '症状标签' },
        { id: 'gv-maps', label: '科室映射' }
      ]
    }
    if (mode === 'evidence') {
      return [
        { id: 'gv-retrieve', label: '实时检索', tone: 'signal' as const },
        { id: 'gv-docs', label: '知识文档' },
        { id: 'gv-add', label: '录入新来源' }
      ]
    }
    return [
      { id: 'gv-metrics', label: '运行指标', tone: 'signal' as const },
      { id: 'gv-review', label: '人工复核' }
    ]
  }, [mode])

  return (
    <Workspace
      spineHidden
      outline={<Outline items={outline} />}
      main={
        <div className="cx-main-inner">
          <header style={{ marginBottom: 'var(--s6)' }}>
            <h1 className="t-title" style={{ marginBottom: 'var(--s2)' }}>{MODE_META[mode].title}</h1>
            <p className="t-meta" style={{ maxWidth: '64ch', lineHeight: 'var(--lh-body)' }}>{MODE_META[mode].desc}</p>
          </header>

          {/* 三种视图此前只能靠手输 URL 到达，等于只有规则页是真的能用的 */}
          <nav className="cx-modes" aria-label="治理视图">
            {MODES.map(item => (
              <button
                key={item.key}
                type="button"
                className="cx-mode"
                data-active={item.key === mode ? 'true' : undefined}
                aria-current={item.key === mode ? 'page' : undefined}
                onClick={() => navigate(`/clinical/${item.key}`)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {query.isLoading ? (
            <Loading label="正在加载治理数据" rows={5} />
          ) : query.isError ? (
            <ErrorState message={(query.error as Error)?.message ?? '未知错误'} onRetry={() => void query.refetch()} />
          ) : mode === 'rules' ? (
            <RulesView data={data} />
          ) : mode === 'evidence' ? (
            <EvidenceView data={data} now={now} />
          ) : (
            <QualityView data={data} />
          )}
        </div>
      }
    />
  )
}

/* ------------------------------------------------------------ 规则视图 */

function RulesView({ data }: { data: Row }) {
  const flags = rows(data.redFlags)
  const symptoms = rows(data.symptoms)
  const maps = rows(data.maps)
  const weightOf = new Map(maps.map(row => [text(row.symptom_keyword) ?? '', num(row.weight)]))
  // 科室名由后端 /clinical/rules 一并下发；拿不到就显示「未归属科室」，不要把 #id 摆上屏
  const deptName = new Map(rows(data.departments).map(row => [num(row.id), text(row.name) ?? '']))
  const deptOf = (id: unknown) => {
    const n = num(id)
    return (n !== undefined ? deptName.get(n) : undefined) ?? '未归属科室'
  }

  return (
    <>
      <Section
        id="gv-redflag"
        index="01"
        title="红旗规则"
        aside={<Pill tone="critical" variant="outline" noDot>{flags.length} 条</Pill>}
      >
        {flags.length === 0 ? (
          <Empty icon={<ShieldCheck />} title="没有红旗规则" desc="规则接口当前没有返回任何红旗规则——这本身是需要处理的安全缺口。" />
        ) : (
          <table className="cx-grid">
            <thead>
              <tr>
                <th scope="col" style={{ width: '16%' }}>规则</th>
                <th scope="col" style={{ width: 64 }}>等级</th>
                <th scope="col" style={{ width: '26%' }}>适用关键词</th>
                <th scope="col">处置建议</th>
                <th scope="col" data-col="id" style={{ width: 52 }}>ID</th>
              </tr>
            </thead>
            <tbody>
              {flags.map(row => (
                <tr key={String(row.id)}>
                  <td><strong>{text(row.name) ?? '未命名规则'}</strong></td>
                  <td><span className="cx-cell-flag" data-tone="critical">等级 {text(row.level) ?? '—'}</span></td>
                  <td className="t-wrap">{text(row.keywords) ?? '未标注'}</td>
                  <td className="t-wrap">{text(row.advice) ?? '未提供'}</td>
                  <td className="t-num faint" data-col="id">#{text(row.id)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section
        id="gv-symptoms"
        index="02"
        title="症状标签"
        aside={<Pill variant="outline" noDot>{symptoms.length} 条</Pill>}
      >
        {symptoms.length === 0 ? (
          <Empty icon={<BookOpenCheck />} title="没有症状标签" desc="患者原话将无法被结构化，只能整段交给模型。" />
        ) : (
          <table className="cx-grid">
            <thead>
              <tr>
                <th scope="col" style={{ width: '18%' }}>症状标签</th>
                <th scope="col" style={{ width: '16%' }}>归属科室</th>
                <th scope="col" style={{ width: 96 }}>映射权重</th>
                <th scope="col">说明</th>
              </tr>
            </thead>
            <tbody>
              {symptoms.map(row => {
                const keyword = text(row.name) ?? ''
                const weight = weightOf.get(keyword)
                return (
                  <tr key={String(row.id)}>
                    <td><strong>{keyword || '未命名'}</strong></td>
                    <td>{deptOf(row.department_id)}</td>
                    <td>
                      {weight === undefined
                        ? <span className="cx-cell-flag" data-tone="caution">未映射</span>
                        : <span className="t-num">权重 {weight}</span>}
                    </td>
                    <td className="t-wrap">{text(row.description) ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="gv-maps" index="03" title="科室映射" aside={<Pill variant="outline" noDot>{maps.length} 条</Pill>}>
        {maps.length === 0 ? (
          <Empty icon={<Link2 />} title="没有映射关系" desc="症状无法落到具体科室，分流建议会退化成模型猜测。" />
        ) : (
          <div className="cx-steps">
            {maps.map(row => (
              <div className="cx-step" key={String(row.id)} style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(96px,auto) 48px' }}>
                <span className="cx-step-title">{text(row.symptom_keyword) ?? '—'}</span>
                <span className="cx-step-title faint">{deptOf(row.department_id)}</span>
                <span className="cx-step-cost" style={{ textAlign: 'right' }}>权重 {text(row.weight) ?? '—'}</span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  )
}

/* ---------------------------------------------------------- 知识视图 */

function EvidenceView({ data, now }: { data: Row; now: number }) {
  const queryClient = useQueryClient()
  const documents = rows(data.documents)
  const bases = rows(data.bases)

  const [q, setQ] = useState('')
  const [results, setResults] = useState<Row[] | null>(null)
  const [retrieving, setRetrieving] = useState(false)

  const [newTitle, setNewTitle] = useState('')
  const [newContent, setNewContent] = useState('')
  const [newBaseId, setNewBaseId] = useState('')

  const pending = documents.filter(doc => text(doc.review_status) === 'PENDING_REVIEW').length
  const approved = documents.filter(doc => ['SOURCE_VERIFIED', 'CLINICIAN_APPROVED'].includes(text(doc.review_status) ?? '')).length

  const retrieve = useMutation({
    mutationFn: () => api.get<Row[]>('/clinical/evidence/retrieve', { q: q.trim(), topK: 4 }),
    onMutate: () => setRetrieving(true),
    onSuccess: result => setResults(Array.isArray(result) ? result : []),
    onError: error => toast.error((error as Error)?.message || '检索失败'),
    onSettled: () => setRetrieving(false)
  })

  const review = useMutation({
    mutationFn: (input: { docId: number; status: string; note: string; organization: string; sourceUrl: string }) =>
      api.post('/clinical/evidence/review', {
        docId: input.docId,
        status: input.status,
        note: input.note,
        organization: input.organization,
        sourceUrl: input.sourceUrl
      }),
    onSuccess: (_r, input) => {
      toast.success(input.status === 'RETIRED' ? '已停用该来源' : '已更新审核状态')
      void queryClient.invalidateQueries({ queryKey: ['clinical', 'evidence', 'console'] })
    },
    onError: error => toast.error((error as Error)?.message || '审核失败')
  })

  const addDoc = useMutation({
    mutationFn: () =>
      api.post('/clinical/evidence/add', {
        baseId: Number(newBaseId || bases[0]?.id || 1),
        title: newTitle.trim(),
        content: newContent.trim()
      }),
    onSuccess: () => {
      toast.success('已录入，默认进入待审核队列')
      setNewTitle('')
      setNewContent('')
      void queryClient.invalidateQueries({ queryKey: ['clinical', 'evidence', 'console'] })
    },
    onError: error => toast.error((error as Error)?.message || '录入失败')
  })

  return (
    <>
      <div className="cx-metrics" style={{ marginBottom: 'var(--s7)' }}>
        <Metric label="知识文档" value={documents.length} />
        <Metric label="已批准" value={approved} sub={documents.length ? `占 ${Math.round((approved / documents.length) * 100)}%` : '—'} />
        <Metric label="待审核" value={pending} sub={pending > 0 ? '这些还不会进入检索' : '队列已清空'} />
        <Metric label="知识库" value={bases.length} />
      </div>

      <Section id="gv-retrieve" index="01" title="实时检索验证" aside={<span className="t-meta">抽查检索质量</span>}>
        <div style={{ display: 'flex', gap: 'var(--s4)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 320px', minWidth: 240 }}>
            <Field label="查询语句">
              <TextInput
                value={q}
                onChange={event => setQ(event.target.value)}
                placeholder="例如：胸痛伴大汗 应该挂什么科"
                onKeyDown={event => { if (event.key === 'Enter' && q.trim()) retrieve.mutate() }}
              />
            </Field>
          </div>
          <Button variant="primary" icon={retrieving ? <Spinner /> : <Search />} disabled={!q.trim() || retrieving} onClick={() => retrieve.mutate()}>
            检索
          </Button>
        </div>

        {results ? (
          results.length === 0 ? (
            <Empty icon={<Search />} title="没有命中任何片段" desc="说明这条查询不会给 Agent 提供依据——这是可接受的结果，不是故障。" />
          ) : (
            <div style={{ marginTop: 'var(--s5)', display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
              {results.map((item, index) => (
                <div className="cx-cite" key={String(item.id ?? index)}>
                  <div className="cx-cite-title">{text(item.title) ?? '未命名来源'}</div>
                  <div>{text(item.content)?.slice(0, 220) ?? ''}</div>
                  <div className="cx-cite-org">
                    {text(item.source_organization) ? <Pill tone="info" variant="outline" noDot>{text(item.source_organization)}</Pill> : null}
                    {num(item.score) !== undefined ? <span className="t-num">相关度 {num(item.score)?.toFixed(2)}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}
      </Section>

      <Section id="gv-docs" index="02" title="知识文档" aside={<Pill variant="outline" noDot>{documents.length} 篇</Pill>}>
        {documents.length === 0 ? (
          <Empty icon={<FileCheck2 />} title="还没有知识文档" desc="没有审核过的来源，Agent 无法给出带依据的结论。" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s3)' }}>
            {documents.map(doc => {
              const status = text(doc.review_status)
              const docId = num(doc.id)
              return (
                <div className="cx-panel" key={String(doc.id)} style={{ padding: 'var(--s5)' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--s3)', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 'var(--fs-sm)' }}>{text(doc.title) ?? '未命名文档'}</strong>
                    <Pill tone={reviewTone(status)} noDot>{REVIEW_LABEL[status ?? ''] ?? status ?? '状态未知'}</Pill>
                    {text(doc.evidence_grade) ? <Pill variant="outline" noDot>{text(doc.evidence_grade)}</Pill> : null}
                    <span className="t-meta" style={{ marginLeft: 'auto' }}>
                      {text(doc.source_organization) ?? '来源未标注'} · {relTime(doc.create_time, now) ?? ''}
                    </span>
                  </div>
                  {text(doc.review_note) ? (
                    <div className="t-meta" style={{ marginTop: 'var(--s3)' }}>审核备注：{text(doc.review_note)}</div>
                  ) : null}
                  <div style={{ display: 'flex', gap: 'var(--s3)', marginTop: 'var(--s4)', flexWrap: 'wrap' }}>
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<CheckCircle2 />}
                      disabled={review.isPending || !docId || status === 'CLINICIAN_APPROVED'}
                      onClick={() => docId && review.mutate({ docId, status: 'CLINICIAN_APPROVED', note: '', organization: text(doc.source_organization) ?? '', sourceUrl: text(doc.source_url) ?? '' })}
                    >
                      临床批准
                    </Button>
                    <Button
                      size="sm"
                      disabled={review.isPending || !docId || status === 'SOURCE_VERIFIED'}
                      onClick={() => docId && review.mutate({ docId, status: 'SOURCE_VERIFIED', note: '', organization: text(doc.source_organization) ?? '', sourceUrl: text(doc.source_url) ?? '' })}
                    >
                      来源核验
                    </Button>
                    <Button
                      size="sm"
                      variant="critical"
                      icon={<X />}
                      disabled={review.isPending || !docId || status === 'RETIRED'}
                      onClick={() => docId && review.mutate({ docId, status: 'RETIRED', note: '人工停用', organization: text(doc.source_organization) ?? '', sourceUrl: text(doc.source_url) ?? '' })}
                    >
                      停用
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Section>

      <Section id="gv-add" index="03" title="录入新来源" aside={<span className="t-meta">默认进入待审核</span>}>
        <div className="cx-deep-grid" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,2fr)' }}>
          <Field label="所属知识库">
            <Select value={newBaseId} onChange={event => setNewBaseId(event.target.value)}>
              <option value="">默认（{text(bases[0]?.name) ?? '第一个库'}）</option>
              {bases.map(base => (
                <option key={String(base.id)} value={String(base.id)}>{text(base.name) ?? `库 ${text(base.id)}`}</option>
              ))}
            </Select>
          </Field>
          <Field label="标题" required>
            <TextInput value={newTitle} onChange={event => setNewTitle(event.target.value)} placeholder="例如：2024 急性胸痛诊疗指南摘要" />
          </Field>
        </div>
        <div style={{ marginTop: 'var(--s5)' }}>
          <Field label="正文摘要" required hint="审核通过后才会被检索到">
            <TextArea rows={4} value={newContent} onChange={event => setNewContent(event.target.value)} placeholder="粘贴指南关键段落" />
          </Field>
        </div>
        <div style={{ marginTop: 'var(--s5)' }}>
          <Button
            variant="primary"
            icon={addDoc.isPending ? <Spinner /> : <FileCheck2 />}
            disabled={!newTitle.trim() || !newContent.trim() || addDoc.isPending}
            onClick={() => addDoc.mutate()}
          >
            录入
          </Button>
        </div>
      </Section>
    </>
  )
}

/* ------------------------------------------------------------ 质量视图 */

const OVERVIEW_LABEL: Array<{ key: string; label: string; suffix?: string }> = [
  { key: 'todayRegistration', label: '今日挂号' },
  { key: 'pendingTriage', label: '待复核' },
  { key: 'waitingPatient', label: '等待患者补充' },
  { key: 'redFlag', label: '红旗命中' },
  { key: 'manualInterventionRate', label: '人工介入率', suffix: '%' },
  { key: 'hitRate', label: '知识命中率', suffix: '%' },
  { key: 'avgAgentLatencyMs', label: '平均时延', suffix: 'ms' },
  { key: 'p95AgentLatencyMs', label: 'P95 时延', suffix: 'ms' }
]

function QualityView({ data }: { data: Row }) {
  const overview = (data.overview ?? {}) as Row
  const manual = data.manualReview

  const manualRows = Array.isArray(manual) ? (manual as Row[]) : []

  return (
    <>
      <Section id="gv-metrics" index="01" title="运行指标">
        {/* 8 项在 auto-fit 下会排成 7+1，第二行只剩一个孤零零的格子。这里固定 4 列。 */}
        <div className="cx-metrics" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          {OVERVIEW_LABEL.map(item => {
            const value = overview[item.key]
            return (
              <Metric
                key={item.key}
                label={item.label}
                value={value === undefined || value === null ? '—' : `${String(value)}${item.suffix ?? ''}`}
              />
            )
          })}
        </div>
      </Section>

      <Section id="gv-review" index="02" title="人工复核" aside={<Pill variant="outline" noDot>{manualRows.length} 条</Pill>}>
        {manualRows.length === 0 ? (
          manual && typeof manual === 'object' && !Array.isArray(manual) ? (
            <div className="cx-steps">
              {Object.entries(manual as Record<string, unknown>).map(([key, value]) => (
                <div className="cx-step" key={key} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                  <span className="cx-step-title">{key}</span>
                  <span className="cx-step-cost">{String(value)}</span>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={<ShieldCheck />} title="没有复核记录" desc="当前区间内没有需要人工介入的事件。" />
          )
        ) : (
          <div className="cx-steps">
            {manualRows.map((row, index) => (
              <div className="cx-step" key={String(row.id ?? index)} style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(96px,auto)' }}>
                <span className="cx-step-title">
                  {/* 复核事件必须带患者与科室，否则一条理由读不出「这是谁的事」 */}
                  {text(row.patient_name) ? (
                    <>
                      <span className="strong">{text(row.patient_name)}</span>
                      {text(row.department_name) ? <span className="faint"> · {text(row.department_name)}</span> : null}
                      <span className="ghost"> — </span>
                    </>
                  ) : null}
                  {text(row.reason) ?? text(row.title) ?? text(row.event_type) ?? '复核事件'}
                </span>
                <span className="cx-step-cost">
                  {reviewStatusLabel(text(row.status)) || (isOn(row.red_flag) ? '红旗' : '')}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>

      <div style={{ marginTop: 'var(--s7)' }}>
        <Micro>判读口径</Micro>
        <p className="cx-help" style={{ marginTop: 'var(--s3)', maxWidth: '64ch', lineHeight: 'var(--lh-body)' }}>
          人工介入率高不代表系统差，而代表系统在不确定处选择了停手。真正需要警惕的是：该停手时没停手。
        </p>
      </div>
    </>
  )
}

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? (value.filter(item => item && typeof item === 'object') as Row[]) : []
}
