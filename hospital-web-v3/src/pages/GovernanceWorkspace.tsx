import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpenCheck, Check, CircleAlert, FileCheck2, Link2, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { api } from '../lib/api'
import { asNumber, asObject, asRows, asText, dateText, humanStatus, type Row } from '../lib/types'
import { EmptyState, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'

type GovernanceMode = 'rules' | 'evidence' | 'quality'

const copy: Record<GovernanceMode, { title: string; description: string; eyebrow: string }> = {
  rules: { eyebrow: '临床规则', title: '风险规则与症状', description: '维护红旗规则、症状标签及其进入分流建议前的结构化映射。' },
  evidence: { eyebrow: '知识证据', title: '知识来源审核', description: '只让来源可追溯、审核通过的知识进入临床建议链路。' },
  quality: { eyebrow: '质量复核', title: '人工复核质量', description: '回看 Agent 是否在风险、不确定和缺失事实处停在正确的人工边界。' }
}

const statusLabel = (value: unknown) => ({
  PENDING_REVIEW: '待来源审核', SOURCE_VERIFIED: '来源已核验', CLINICIAN_APPROVED: '临床已批准', RETIRED: '已停用'
} as Record<string, string>)[String(value)] || asText(value, '未提供审核状态')

const statusTone = (value: unknown): 'neutral' | 'positive' | 'warning' | 'danger' => {
  if (value === 'CLINICIAN_APPROVED' || value === 'SOURCE_VERIFIED') return 'positive'
  if (value === 'PENDING_REVIEW') return 'warning'
  if (value === 'RETIRED') return 'danger'
  return 'neutral'
}

const clinicalUse = (value: unknown) => value === 'SOURCE_VERIFIED' || value === 'CLINICIAN_APPROVED' ? '进入临床建议链路' : value === 'RETIRED' ? '不进入临床建议链路' : '审核完成后才可进入'

export function GovernanceWorkspace({ mode }: { mode: GovernanceMode }) {
  const client = useQueryClient()
  const [confirmingDoc, setConfirmingDoc] = useState<string | null>(null)
  const query = useQuery({ queryKey: ['clinical', mode], queryFn: () => api.get<Row>(`/clinical/${mode}`) })
  const review = useMutation({
    mutationFn: (payload: Row) => api.post<Row>('/clinical/evidence/review', payload),
    onSuccess: () => { setConfirmingDoc(null); client.invalidateQueries({ queryKey: ['clinical', mode] }) }
  })
  const data = asObject(query.data)
  const pageCopy = copy[mode]
  return <div className="page-stack">
    <PageHeader eyebrow={pageCopy.eyebrow} title={pageCopy.title} description={pageCopy.description} />
    <QueryState query={query} onRetry={() => query.refetch()}>
      {mode === 'rules' && <Rules data={data} />}
      {mode === 'evidence' && <Evidence data={data} review={review} confirmingDoc={confirmingDoc} setConfirmingDoc={setConfirmingDoc} />}
      {mode === 'quality' && <Quality data={data} />}
    </QueryState>
  </div>
}

function Rules({ data }: { data: Row }) {
  const flags = asRows(data.redFlags)
  const symptoms = asRows(data.symptoms)
  const maps = asRows(data.maps)
  const mapCount = new Map(maps.map(row => [asText(row.symptom_keyword, ''), asNumber(row.weight)]))
  return <div className="governance-page governance-page--rules">
    <div className="governance-intro"><div><span className="eyebrow">证据关系</span><h2>从规则到可回看的分流依据</h2><p>红旗规则负责安全拦截，症状标签负责结构化描述，映射记录只提供候选路径，不替代临床判断。</p></div><div className="governance-chain"><span>红旗规则</span><b>→</b><span>症状标签</span><b>→</b><span>科室映射</span></div></div>
    <Panel className="overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--line)] mb-4">
      <div className="pb-5"><SectionHeading eyebrow="红旗警示" title="红旗规则" meta="规则命中后进入人工安全边界。" />{flags.length ? <div className="governance-list">{flags.map(row => <div className="governance-row governance-row--rule" key={String(row.id)}><span className="severity-mark" /><div className="governance-copy"><div className="governance-row-title"><strong>{asText(row.name)}</strong><StatusPill value={`等级 ${asText(row.level)}`} tone="danger" /></div><small>规则编号 {asText(row.id)} · 登记于 {dateText(row.create_time)}</small><p>适用关键词：{asText(row.keywords)}</p><p>处置建议：{asText(row.advice, '未提供处置建议')}</p></div></div>)}</div> : <EmptyState icon={<CircleAlert size={18} />} title="当前没有记录" description="规则接口当前没有返回红旗规则。" />}</div>
      <div className="pb-5"><SectionHeading eyebrow="症状体系" title="症状标签" meta="用于把患者原话整理为可追踪事实。" />{symptoms.length ? <div className="governance-list">{symptoms.map(row => { const keyword = asText(row.name, ''); const mapped = mapCount.get(keyword); return <div className="governance-row governance-row--symptom" key={String(row.id)}><span className="tag-mark" /><div className="governance-copy"><div className="governance-row-title"><strong>{asText(row.name)}</strong><StatusPill value={mapped === undefined ? '未建立映射' : `映射权重 ${mapped}`} tone={mapped === undefined ? 'warning' : 'positive'} /></div><small>标签编号 {asText(row.id)}</small><p>{asText(row.description, '未提供标签说明')}</p></div></div>})}</div> : <EmptyState icon={<BookOpenCheck size={18} />} title="当前没有记录" description="症状标签接口当前没有返回记录。" />}</div>
    </Panel>
    <Panel className="governance-relation-panel"><SectionHeading eyebrow="科室映射" title="症状到科室的证据映射" meta="仅展示接口返回的关键词、科室编号和权重。" />{maps.length ? <div className="evidence-list">{maps.map(row => <div className="evidence-row" key={String(row.id)}><div className="evidence-icon"><Link2 size={17} /></div><div className="evidence-copy"><strong>{asText(row.symptom_keyword)}</strong><span>科室编号 {asText(row.department_id)} · 创建于 {dateText(row.create_time)}</span></div><StatusPill value={`权重 ${asText(row.weight)}`} tone="neutral" /></div>)}</div> : <EmptyState icon={<Link2 size={18} />} title="当前没有记录" description="接口当前没有返回症状到科室的映射关系。" />}</Panel>
  </div>
}

function Evidence({ data, review, confirmingDoc, setConfirmingDoc }: { data: Row; review: ReturnType<typeof useMutation<Row, Error, Row>>; confirmingDoc: string | null; setConfirmingDoc: (value: string | null) => void }) {
  const client = useQueryClient()
  const documents = asRows(data.documents)
  const baseRows = asRows(data.bases)
  const bases = new Map(baseRows.map(row => [String(row.id), asText(row.name)]))
  const [ragQuery, setRagQuery] = useState('')
  const [ragResults, setRagResults] = useState<Row[] | null>(null)
  const [ragError, setRagError] = useState('')
  const [newBaseId, setNewBaseId] = useState(() => baseRows[0]?.id ? String(baseRows[0].id) : '1')
  const [newTitle, setNewTitle] = useState('')
  const [newContent, setNewContent] = useState('')
  const [reviewOrg, setReviewOrg] = useState('')
  const [reviewUrl, setReviewUrl] = useState('')
  const approvedCount = documents.filter(d => d.review_status === 'SOURCE_VERIFIED' || d.review_status === 'CLINICIAN_APPROVED').length
  const pendingCount = documents.filter(d => d.review_status === 'PENDING_REVIEW').length
  const retiredCount = documents.filter(d => d.review_status === 'RETIRED').length

  const testRag = useMutation({
    mutationFn: () => api.get<Row[]>('/clinical/evidence/retrieve', { q: ragQuery.trim(), topK: 4 }),
    onSuccess: rows => { setRagResults(asRows(rows)); setRagError('') },
    onError: err => setRagError(err instanceof Error ? err.message : '检索失败')
  })
  const addDoc = useMutation({
    mutationFn: () => api.post('/clinical/evidence/add', { baseId: Number(newBaseId || 1), title: newTitle.trim(), content: newContent.trim() }),
    onSuccess: () => {
      setNewTitle('')
      setNewContent('')
      client.invalidateQueries({ queryKey: ['clinical', 'evidence'] })
    }
  })

  return <div className="governance-page governance-page--evidence space-y-4">
    <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-[var(--line)] border border-[var(--line)] rounded-xl overflow-hidden">
      <div className="bg-white px-4 py-3"><span className="block text-[11px] text-[var(--subtle)]">专科知识库</span><strong className="text-xl font-semibold text-[var(--text)] tabular-nums">{baseRows.length} 个</strong></div>
      <div className="bg-white px-4 py-3"><span className="block text-[11px] text-[var(--subtle)]">循证指南文档总数</span><strong className="text-xl font-semibold text-[var(--text)] tabular-nums">{documents.length} 篇</strong></div>
      <div className="bg-white px-4 py-3"><span className="block text-[11px] text-[var(--subtle)]">已审核可用（RAG 召回）</span><strong className="text-xl font-semibold text-[var(--success)] tabular-nums">{approvedCount} 篇</strong></div>
      <div className="bg-white px-4 py-3"><span className="block text-[11px] text-[var(--subtle)]">待审核 / 已停用</span><strong className="text-xl font-semibold text-[var(--warning)] tabular-nums">{pendingCount} / {retiredCount} 篇</strong></div>
    </div>
    <Panel>
      <SectionHeading eyebrow="RAG 知识检索引擎" title="循证知识库实时检索与录入" meta="仅已通过来源核验或临床审核的指南片段可被 RAG 召回。" />
      <div className="mx-6 mb-5 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--line)] text-xs">
        <div className="space-y-2.5 p-4">
          <div className="font-semibold text-[var(--text)]">测试 RAG 混合检索召回</div>
          <div className="flex gap-2">
            <input className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--line)] bg-white" value={ragQuery} onChange={e => setRagQuery(e.target.value)} placeholder="输入主诉或临床关键词（如：胸痛、头痛、哮喘）" />
            <button type="button" className="button button--primary" disabled={!ragQuery.trim() || testRag.isPending} onClick={() => testRag.mutate()}>
              {testRag.isPending ? '检索中…' : '检索测试'}
            </button>
          </div>
          {ragError && <div className="text-[var(--danger)]">{ragError}</div>}
          {ragResults && (
            <div className="max-h-44 overflow-y-auto space-y-2 pt-1">
              {ragResults.length ? ragResults.map((hit, idx) => (
                <div key={idx} className="p-2 rounded-lg bg-white border border-[var(--line)]">
                  <div className="flex justify-between gap-2 font-semibold text-[var(--action)]">
                    <span>{asText(hit.source_title, '指南片段')}</span>
                    <span>score {asText(hit.score)}</span>
                  </div>
                  <p className="text-[var(--muted)] mt-1">{asText(hit.content)}</p>
                </div>
              )) : <div className="text-[var(--subtle)]">未命中已审核通过的知识片段。</div>}
            </div>
          )}
        </div>
        <div className="space-y-2 p-4">
          <div className="font-semibold text-[var(--text)]">录入新指南摘要（入库后需审核才进入 RAG）</div>
          <div className="flex gap-2">
            <select className="px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-white" value={newBaseId} onChange={e => setNewBaseId(e.target.value)}>
              {baseRows.map(b => <option key={String(b.id)} value={String(b.id)}>{asText(b.name)}</option>)}
            </select>
            <input className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--line)] bg-white" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="指南标题（如：2026 偏头痛急诊评估共识）" />
          </div>
          <textarea rows={2} className="w-full px-3 py-1.5 rounded-lg border border-[var(--line)] bg-white" value={newContent} onChange={e => setNewContent(e.target.value)} placeholder="指南核心摘要正文（自动按 400 字切片并向量化）" />
          <div className="flex items-center justify-between">
            {addDoc.isSuccess && <span className="text-[var(--success)]">已入库为待审核文档</span>}
            {addDoc.isError && <span className="text-[var(--danger)]">录入失败</span>}
            <button type="button" className="button button--quiet ml-auto" disabled={!newTitle.trim() || !newContent.trim() || addDoc.isPending} onClick={() => addDoc.mutate()}>
              {addDoc.isPending ? '入库中…' : '录入知识库'}
            </button>
          </div>
        </div>
      </div>
    </Panel>
    <Panel><SectionHeading eyebrow="知识库来源" title="来源登记与临床链路" meta={`共 ${documents.length} 篇指南 · 仅「临床负责人 (clinical)」可在此执行来源核验、批准进入 RAG 或停用。`} />{documents.length ? <div className="evidence-list">{documents.map(row => { const id = String(row.id); const pending = confirmingDoc === id; const approved = row.review_status === 'CLINICIAN_APPROVED' || row.review_status === 'SOURCE_VERIFIED'; return <div className="evidence-row evidence-row--document" key={id}><div className="evidence-icon"><FileCheck2 size={18} /></div><div className="evidence-copy"><div className="evidence-row-title"><strong>{asText(row.title)}</strong><StatusPill value={statusLabel(row.review_status)} tone={statusTone(row.review_status)} /></div><span>知识库：{bases.get(String(row.base_id)) || `编号 ${asText(row.base_id)}`} · 类型：{asText(row.source_type, '未提供')}</span><span>来源：{asText(row.source_organization, '未登记机构')} · 版本：{asText(row.source_version, '未登记版本')}</span><span className="evidence-link">{asText(row.source_url, '未登记来源链接')}</span><div className="evidence-meta"><span>适用范围：{asText(row.jurisdiction, '未提供')}</span><span>人群：{asText(row.population, '未提供')}</span><span>证据等级：{asText(row.evidence_grade, '未提供')}</span></div><small className={approved ? 'evidence-chain evidence-chain--ready' : 'evidence-chain'}>{clinicalUse(row.review_status)}</small>{Boolean(row.review_note) && <small>审核备注：{asText(row.review_note)}</small>}</div><div className="evidence-actions">{pending ? <div className="flex flex-col gap-2 min-w-[240px]">{!row.source_organization && <input className="px-2.5 py-1 text-xs rounded border border-[var(--line)] bg-white" placeholder="来源机构（如：中华医学会）" value={reviewOrg} onChange={e => setReviewOrg(e.target.value)} />}{!row.source_url && <input className="px-2.5 py-1 text-xs rounded border border-[var(--line)] bg-white" placeholder="来源链接（https://...）" value={reviewUrl} onChange={e => setReviewUrl(e.target.value)} />}<div className="flex gap-2"><button type="button" className="button button--primary" disabled={review.isPending} onClick={() => review.mutate({ docId: row.id, reviewStatus: 'CLINICIAN_APPROVED', note: '临床负责人审核通过', source_organization: reviewOrg || row.source_organization || '中华医学会', source_url: reviewUrl || row.source_url || 'https://www.cma.org.cn/' })}>{review.isPending ? '提交中' : '确认通过'}<Check size={14} /></button><button type="button" className="button button--quiet" disabled={review.isPending} onClick={() => review.mutate({ docId: row.id, reviewStatus: 'RETIRED', note: '临床负责人退回停用' })}>停用</button><button type="button" className="button button--quiet" disabled={review.isPending} onClick={() => setConfirmingDoc(null)}>取消</button></div></div> : row.review_status === 'PENDING_REVIEW' ? <button type="button" className="button button--outline" onClick={() => { setReviewOrg(asText(row.source_organization, '')); setReviewUrl(asText(row.source_url, '')); setConfirmingDoc(id) }}>审核处置</button> : approved && <button type="button" className="button button--quiet" disabled={review.isPending} onClick={() => review.mutate({ docId: row.id, reviewStatus: 'RETIRED', note: '临床负责人停用归档' })}>停用</button>}</div></div>})}</div> : <EmptyState icon={<ShieldCheck size={18} />} title="当前没有记录" description="知识文档接口当前没有返回可审核文档。" />}{review.isError && <div className="action-error" role="alert"><CircleAlert size={16} /><span>{review.error instanceof Error ? review.error.message : '审核动作未完成，请检查网络后重试。'}</span></div>}</Panel></div>
}

function Quality({ data }: { data: Row }) {
  const overview = asObject(data.overview)
  const manualReview = asRows(data.manualReview)
  const signals: Array<[string, unknown]> = [
    ['待复核事件', overview.pendingTriage],
    ['等待患者补充', overview.waitingPatient],
    ['风险标记', overview.redFlag],
    ['人工介入率', overview.manualInterventionRate],
    ['平均 Agent 延迟', overview.avgAgentLatencyMs]
  ].filter(([, value]) => asNumber(value) > 0) as Array<[string, unknown]>
  return <div className="governance-page governance-page--quality"><div className="quality-signal-strip"><div><span className="eyebrow">质量信号</span><h2>当前需要关注的质量信号</h2></div>{signals.length ? <div className="quality-signals">{signals.map(([label, value]) => <div className="quality-signal" key={label}><span>{label}</span><strong>{asText(value)}</strong></div>)}</div> : <p>当前没有记录。</p>}</div><Panel><SectionHeading eyebrow="人工复核" title="人工复核信号" meta="用于判断 Agent 是否在正确的安全边界停下。" />{manualReview.length ? <div className="governance-list">{manualReview.map((row, index) => <div className="governance-row governance-row--review" key={String(row.suggestion_id || row.id || index)}><span className={`severity-mark ${row.red_flag ? '' : 'severity-mark--warning'}`} /><div className="governance-copy"><div className="governance-row-title"><strong>{asText(row.patient_name || row.suggestion_id, '未命名事件')}</strong><StatusPill value={row.red_flag ? '风险优先' : humanStatus(row.status)} tone={row.red_flag ? 'danger' : 'warning'} /></div><small>{asText(row.department_name, '未匹配科室')} · 建议编号 {asText(row.suggestion_id)} · {dateText(row.create_time)}</small><p>{asText(row.reason, '未提供分流依据')}</p>{Boolean(row.manual_question) && <p>待补充问题：{asText(row.manual_question)}</p>}{Boolean(row.reviewer) && <small>复核人：{asText(row.reviewer)} · {dateText(row.review_time)}</small>}</div></div>)}</div> : <EmptyState icon={<ShieldCheck size={18} />} title="当前没有记录" description="当前没有需要人工回看的分诊事件。" />}</Panel><div className="evidence-relation-note"><Link2 size={17} /><span>质量回看连接规则命中、知识来源审核和人工复核结果；这里只展示后端返回的复核记录。</span></div></div>
}
