import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpenCheck, Check, CircleAlert, FileCheck2, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { asObject, asRows, asText, humanStatus, type Row } from '../lib/types'
import { EmptyState, Metric, PageHeader, Panel, QueryState, SectionHeading, StatusPill } from '../components/Primitives'

type GovernanceMode = 'rules' | 'evidence' | 'quality'

export function GovernanceWorkspace({ mode }: { mode: GovernanceMode }) {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['clinical', mode], queryFn: () => api.get<Row>(`/clinical/${mode}`) })
  const review = useMutation({ mutationFn: (payload: Row) => api.post<Row>('/clinical/evidence/review', payload), onSuccess: () => client.invalidateQueries({ queryKey: ['clinical', mode] }) })
  const copy = {
    rules: ['', '风险规则', ''],
    evidence: ['', '知识依据', ''],
    quality: ['', '质量回看', '']
  }[mode]
  const data = asObject(query.data)
  return <div className="page-stack"><PageHeader eyebrow={copy[0]} title={copy[1]} description={copy[2]} /><QueryState query={query} onRetry={() => query.refetch()}>{mode === 'rules' && <Rules data={data} />}{mode === 'evidence' && <Evidence data={data} review={review} />}{mode === 'quality' && <Quality data={data} />}</QueryState></div>
}

function Rules({ data }: { data: Row }) {
  const flags = asRows(data.redFlags); const symptoms = asRows(data.symptoms)
  return <><div className="metric-row"><Metric label="红旗规则" value={flags.length} note="当前受控条目" tone="danger" /><Metric label="症状标签" value={symptoms.length} note="可用于事实整理" tone="positive" /><Metric label="治理边界" value="不下诊断" note="只提供可回看依据" /></div><div className="governance-grid"><Panel><SectionHeading eyebrow="RED FLAGS" title="风险规则" meta="触发后优先进入人工边界。" />{flags.length ? <div className="governance-list">{flags.map(row => <div className="governance-row" key={String(row.id)}><span className="severity-mark" /><div><strong>{asText(row.name)}</strong><small>{asText(row.keywords)}</small></div><StatusPill value={`等级 ${asText(row.level)}`} tone="danger" /></div>)}</div> : <EmptyState icon={<CircleAlert size={18} />} title="暂无风险规则" description="后端没有返回红旗规则。" />}</Panel><Panel><SectionHeading eyebrow="SYMPTOM TAXONOMY" title="症状标签" meta="用于结构化患者描述。" />{symptoms.length ? <div className="governance-list">{symptoms.map(row => <div className="governance-row" key={String(row.id)}><span className="tag-mark" /><div><strong>{asText(row.name)}</strong><small>{asText(row.description)}</small></div></div>)}</div> : <EmptyState icon={<BookOpenCheck size={18} />} title="暂无症状标签" description="后端没有返回症状标签。" />}</Panel></div></>
}

function Evidence({ data, review }: { data: Row; review: ReturnType<typeof useMutation<Row, Error, Row>> }) {
  const documents = asRows(data.documents)
  return <Panel><SectionHeading eyebrow="KNOWLEDGE SOURCES" title="知识文档审核" meta="没有来源的内容不进入临床建议链路。" /><div className="evidence-list">{documents.length ? documents.map(row => <div className="evidence-row" key={String(row.id)}><div className="evidence-icon"><FileCheck2 size={18} /></div><div className="evidence-copy"><strong>{asText(row.title)}</strong><span>{asText(row.source_organization)} · 权威等级 {asText(row.authority_level)}</span></div><div className="evidence-actions"><StatusPill value={humanStatus(row.review_status)} tone={row.review_status === 'PENDING_REVIEW' ? 'warning' : 'positive'} />{row.review_status === 'PENDING_REVIEW' && <button className="button button--outline" disabled={review.isPending} onClick={() => review.mutate({ docId: row.id, reviewStatus: 'CLINICIAN_APPROVED', note: '临床负责人审核通过' })}><Check size={14} />审核通过</button>}</div></div>) : <EmptyState icon={<ShieldCheck size={18} />} title="暂无知识文档" description="后端没有返回可审核文档。" />}</div></Panel>
}

function Quality({ data }: { data: Row }) {
  const overview = asObject(data.overview); const manualReview = asRows(data.manualReview)
  return <><div className="metric-grid">{Object.entries(overview).slice(0, 8).map(([key, value]) => <Metric key={key} label={key} value={asText(value)} note="质量信号" tone="positive" />)}</div><Panel><SectionHeading eyebrow="MANUAL REVIEW" title="人工复核信号" meta="用于判断 Agent 是否正确停在人工边界。" />{manualReview.length ? <div className="governance-list">{manualReview.map((row, index) => <div className="governance-row" key={String(row.id || index)}><span className="severity-mark" /><div><strong>{asText(row.queue_code || row.patient_name)}</strong><small>{asText(row.reason, '未提供原因')}</small></div><StatusPill value="需要回看" tone="warning" /></div>)}</div> : <EmptyState icon={<ShieldCheck size={18} />} title="暂无人工复核信号" description="当前没有需要回看的事件。" />}</Panel></>
}
