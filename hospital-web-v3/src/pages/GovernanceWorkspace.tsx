import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpenCheck, Check, CircleAlert, FileCheck2, Link2, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { api } from '../lib/api'
import { asObject, asRows, asText, dateText, type Row } from '../lib/types'
import { EmptyState, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'

type GovernanceMode = 'rules' | 'evidence' | 'quality'

const copy: Record<GovernanceMode, { title: string; description: string; eyebrow: string }> = {
  rules: { eyebrow: 'CLINICAL RULES', title: '风险规则与症状', description: '维护红旗规则、症状标签及其进入分流建议前的结构化映射。' },
  evidence: { eyebrow: 'KNOWLEDGE EVIDENCE', title: '知识来源审核', description: '只让来源可追溯、审核通过的知识进入临床建议链路。' },
  quality: { eyebrow: 'QUALITY REVIEW', title: '人工复核质量', description: '回看 Agent 是否在风险、不确定和缺失事实处停在正确的人工边界。' }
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
    <div className="governance-intro"><div><span className="eyebrow">EVIDENCE RELATION</span><h2>从规则到可回看的分流依据</h2><p>红旗规则负责安全拦截，症状标签负责结构化描述，映射记录只提供候选路径，不替代临床判断。</p></div><div className="governance-chain"><span>红旗规则</span><b>→</b><span>症状标签</span><b>→</b><span>科室映射</span></div></div>
    <div className="governance-grid governance-grid--rules">
      <Panel><SectionHeading eyebrow="RED FLAGS" title="红旗规则" meta="规则命中后进入人工安全边界。" />{flags.length ? <div className="governance-list">{flags.map(row => <div className="governance-row governance-row--rule" key={String(row.id)}><span className="severity-mark" /><div className="governance-copy"><div className="governance-row-title"><strong>{asText(row.name)}</strong><StatusPill value={`等级 ${asText(row.level)}`} tone="danger" /></div><small>规则编号 {asText(row.id)} · 登记于 {dateText(row.create_time)}</small><p>适用关键词：{asText(row.keywords)}</p><p>处置建议：{asText(row.advice, '未提供处置建议')}</p></div></div>)}</div> : <EmptyState icon={<CircleAlert size={18} />} title="当前没有记录" description="规则接口当前没有返回红旗规则。" />}</Panel>
      <Panel><SectionHeading eyebrow="SYMPTOM TAXONOMY" title="症状标签" meta="用于把患者原话整理为可追踪事实。" />{symptoms.length ? <div className="governance-list">{symptoms.map(row => { const keyword = asText(row.name, ''); const mapped = mapCount.get(keyword); return <div className="governance-row governance-row--symptom" key={String(row.id)}><span className="tag-mark" /><div className="governance-copy"><div className="governance-row-title"><strong>{asText(row.name)}</strong><StatusPill value={mapped === undefined ? '未建立映射' : `映射权重 ${mapped}`} tone={mapped === undefined ? 'warning' : 'positive'} /></div><small>标签编号 {asText(row.id)}</small><p>{asText(row.description, '未提供标签说明')}</p></div></div>})}</div> : <EmptyState icon={<BookOpenCheck size={18} />} title="当前没有记录" description="症状标签接口当前没有返回记录。" />}</Panel>
    </div>
    <Panel className="governance-relation-panel"><SectionHeading eyebrow="DEPARTMENT MAPPING" title="症状到科室的证据映射" meta="仅展示接口返回的关键词、科室编号和权重。" />{maps.length ? <div className="evidence-list">{maps.map(row => <div className="evidence-row" key={String(row.id)}><div className="evidence-icon"><Link2 size={17} /></div><div className="evidence-copy"><strong>{asText(row.symptom_keyword)}</strong><span>科室编号 {asText(row.department_id)} · 创建于 {dateText(row.create_time)}</span></div><StatusPill value={`权重 ${asText(row.weight)}`} tone="neutral" /></div>)}</div> : <EmptyState icon={<Link2 size={18} />} title="当前没有记录" description="接口当前没有返回症状到科室的映射关系。" />}</Panel>
  </div>
}

function Evidence({ data, review, confirmingDoc, setConfirmingDoc }: { data: Row; review: ReturnType<typeof useMutation<Row, Error, Row>>; confirmingDoc: string | null; setConfirmingDoc: (value: string | null) => void }) {
  const documents = asRows(data.documents)
  const bases = new Map(asRows(data.bases).map(row => [String(row.id), asText(row.name)]))
  return <div className="governance-page governance-page--evidence"><Panel><SectionHeading eyebrow="KNOWLEDGE SOURCES" title="来源登记与临床链路" meta="审核状态、来源机构和链接共同决定是否可被检索。" />{documents.length ? <div className="evidence-list">{documents.map(row => { const id = String(row.id); const pending = confirmingDoc === id; const approved = row.review_status === 'CLINICIAN_APPROVED'; return <div className="evidence-row evidence-row--document" key={id}><div className="evidence-icon"><FileCheck2 size={18} /></div><div className="evidence-copy"><div className="evidence-row-title"><strong>{asText(row.title)}</strong><StatusPill value={statusLabel(row.review_status)} tone={statusTone(row.review_status)} /></div><span>知识库：{bases.get(String(row.base_id)) || `编号 ${asText(row.base_id)}`} · 类型：{asText(row.source_type, '未提供')}</span><span>来源：{asText(row.source_organization, '未登记机构')} · 版本：{asText(row.source_version, '未登记版本')}</span><span className="evidence-link">{asText(row.source_url, '未登记来源链接')}</span><div className="evidence-meta"><span>适用范围：{asText(row.jurisdiction, '未提供')}</span><span>人群：{asText(row.population, '未提供')}</span><span>证据等级：{asText(row.evidence_grade, '未提供')}</span></div><small className={approved ? 'evidence-chain evidence-chain--ready' : 'evidence-chain'}>{clinicalUse(row.review_status)}</small>{Boolean(row.review_note) && <small>审核备注：{asText(row.review_note)}</small>}</div><div className="evidence-actions">{pending ? <><button type="button" className="button button--primary" disabled={review.isPending} onClick={() => review.mutate({ docId: row.id, reviewStatus: 'CLINICIAN_APPROVED', note: '临床负责人审核通过' })}>{review.isPending ? '提交中' : '确认审核通过'}<Check size={14} /></button><button type="button" className="button button--quiet" disabled={review.isPending} onClick={() => setConfirmingDoc(null)}>取消</button></> : row.review_status === 'PENDING_REVIEW' && <button type="button" className="button button--outline" onClick={() => setConfirmingDoc(id)}>审核通过</button>}</div></div>})}</div> : <EmptyState icon={<ShieldCheck size={18} />} title="当前没有记录" description="知识文档接口当前没有返回可审核文档。" />}{review.isError && <div className="action-error" role="alert"><CircleAlert size={16} /><span>{review.error instanceof Error ? review.error.message : '审核动作未完成，请检查网络后重试。'}</span></div>}</Panel></div>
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
  return <div className="governance-page governance-page--quality"><div className="quality-signal-strip"><div><span className="eyebrow">QUALITY SIGNALS</span><h2>当前需要关注的质量信号</h2></div>{signals.length ? <div className="quality-signals">{signals.map(([label, value]) => <div className="quality-signal" key={label}><span>{label}</span><strong>{asText(value)}</strong></div>)}</div> : <p>当前没有记录。</p>}</div><Panel><SectionHeading eyebrow="MANUAL REVIEW" title="人工复核信号" meta="用于判断 Agent 是否在正确的安全边界停下。" />{manualReview.length ? <div className="governance-list">{manualReview.map((row, index) => <div className="governance-row governance-row--review" key={String(row.suggestion_id || row.id || index)}><span className={`severity-mark ${row.red_flag ? '' : 'severity-mark--warning'}`} /><div className="governance-copy"><div className="governance-row-title"><strong>{asText(row.patient_name || row.suggestion_id, '未命名事件')}</strong><StatusPill value={row.red_flag ? '风险优先' : asText(row.status, '待复核')} tone={row.red_flag ? 'danger' : 'warning'} /></div><small>{asText(row.department_name, '未匹配科室')} · 建议编号 {asText(row.suggestion_id)} · {dateText(row.create_time)}</small><p>{asText(row.reason, '未提供分流依据')}</p>{Boolean(row.manual_question) && <p>待补充问题：{asText(row.manual_question)}</p>}{Boolean(row.reviewer) && <small>复核人：{asText(row.reviewer)} · {dateText(row.review_time)}</small>}</div></div>)}</div> : <EmptyState icon={<ShieldCheck size={18} />} title="当前没有记录" description="当前没有需要人工回看的分诊事件。" />}</Panel><div className="evidence-relation-note"><Link2 size={17} /><span>质量回看连接规则命中、知识来源审核和人工复核结果；这里只展示后端返回的复核记录。</span></div></div>
}

function asNumber(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
