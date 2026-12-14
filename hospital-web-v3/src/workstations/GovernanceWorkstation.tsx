import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, BookOpen, Search, ShieldAlert, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asArray, asNumber, asRawText, asText, humanStatus, type Row } from '../lib/types'
import { useRouteTab } from '../app/useRouteTab'
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  MetricTile,
  Panel,
  PanelHeader,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea
} from '../components/ui/primitives'
import { isTriageSuggestion, parseList } from '../lib/dto'

/** red_flag_rule.level：1 紧急硬拦截、2 高危需急诊评估、3 提示关注。 */
const RED_FLAG_LEVELS: Record<string, { label: string; tone: 'critical' | 'caution' | 'neutral' }> = {
  '1': { label: '紧急硬拦截', tone: 'critical' },
  '2': { label: '高危转急诊', tone: 'caution' },
  '3': { label: '提示关注', tone: 'neutral' }
}

export function GovernanceWorkstation() {
  const qc = useQueryClient()
  const { tab, setTab } = useRouteTab('/clinical', 'evidence')
  const [ragQuery, setRagQuery] = useState('')
  const [ragHits, setRagHits] = useState<Row[]>([])
  const [ragSearching, setRagSearching] = useState(false)
  const [ragSearched, setRagSearched] = useState(false)
  const [uploading, setUploading] = useState(false)
  // 终审通过/退回待审先经确认弹窗，pending 期间弹窗锁定防重复提交
  const [reviewTarget, setReviewTarget] = useState<{ doc: Row; reviewStatus: 'CLINICIAN_APPROVED' | 'PENDING_REVIEW' } | null>(null)
  const [docForm, setDocForm] = useState({ baseId: '1', title: '', content: '' })
  const [reviewMeta, setReviewMeta] = useState<Record<number, { org: string; url: string; note: string }>>({})
  const fileRef = useRef<HTMLInputElement>(null)

  const rules = useQuery({
    queryKey: ['clinical-rules'],
    enabled: tab === 'rules',
    queryFn: () => api.get<Row>('/clinical/rules')
  })

  const evidence = useQuery({
    queryKey: ['clinical-evidence'],
    enabled: tab === 'evidence',
    queryFn: () => api.get<Row>('/clinical/evidence')
  })

  const quality = useQuery({
    queryKey: ['clinical-quality'],
    enabled: tab === 'quality',
    queryFn: async () => {
      const data = await api.get<Row>('/clinical/quality')
      // 待复核队列是分诊建议行，套 DTO guard 校验，结构漂移进错误态而非空队列
      if (data?.manualReview !== undefined) parseList(data.manualReview, isTriageSuggestion, '待人工复核队列')
      return data
    }
  })

  const runRagSearch = async () => {
    if (!ragQuery.trim() || ragSearching) return
    setRagSearching(true)
    try {
      const hits = await api.get<Row[]>('/clinical/evidence/retrieve', { q: ragQuery.trim(), topK: 5 })
      setRagHits(asArray(hits))
      setRagSearched(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '检索失败')
    } finally {
      setRagSearching(false)
    }
  }

  const addDoc = useMutation({
    mutationFn: () => api.post('/clinical/evidence/add', { baseId: Number(docForm.baseId), title: docForm.title, content: docForm.content }),
    onSuccess: () => {
      setDocForm({ baseId: '1', title: '', content: '' })
      qc.invalidateQueries({ queryKey: ['clinical-evidence'] })
      toast.success('已录入指南草稿，请完成来源核验与终审')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '录入失败')
  })

  const uploadDoc = async (file: File) => {
    if (uploading) return
    // 与后端口径一致：文件 ≤10MB，提取正文 ≤20 万字（超限后端明确报错，不截断）。
    if (file.size > 10 * 1024 * 1024) {
      toast.error('知识库文件不能超过 10 MB')
      return
    }
    setUploading(true)
    const fd = new FormData()
    fd.append('baseId', docForm.baseId)
    fd.append('file', file)
    try {
      await api.upload('/clinical/evidence/upload', fd)
      qc.invalidateQueries({ queryKey: ['clinical-evidence'] })
      toast.success(`已上传指南文档：${file.name}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '上传失败')
    } finally {
      setUploading(false)
    }
  }

  const reviewDoc = useMutation({
    // 后端只接受 PENDING_REVIEW / SOURCE_VERIFIED / CLINICIAN_APPROVED / RETIRED，
    // 之前的 REJECTED 会被直接拒单
    mutationFn: async ({ docId, reviewStatus }: { docId: number; reviewStatus: 'SOURCE_VERIFIED' | 'CLINICIAN_APPROVED' | 'PENDING_REVIEW' }) => {
      const meta = reviewMeta[docId] ?? { org: '', url: '', note: '' }
      // 来源必须由审核人按实际核验填写，未记录不得默认填充权威机构
      if (reviewStatus !== 'PENDING_REVIEW' && (!meta.org.trim() || !meta.url.trim() || !meta.note.trim())) {
        throw new Error('审核通过前必须填写来源机构、来源链接与审核意见')
      }
      if (reviewStatus === 'PENDING_REVIEW') {
        return api.post('/clinical/evidence/review', { docId, reviewStatus, note: meta.note })
      }
      // 来源登记与审核通过分离：先登记来源，再单独提交审核，后端拒绝同请求自填自审。
      await api.post('/clinical/evidence/review', {
        docId,
        reviewStatus: 'PENDING_REVIEW',
        sourceOrganization: meta.org,
        sourceUrl: meta.url,
        note: meta.note
      })
      return api.post('/clinical/evidence/review', { docId, reviewStatus, note: meta.note })
    },
    onSuccess: () => {
      setReviewTarget(null)
      qc.invalidateQueries({ queryKey: ['clinical-evidence'] })
      toast.success('知识库审核状态已更新')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '审核失败')
  })

  const docs = asArray(evidence.data?.documents)
  const bases = asArray(evidence.data?.bases)
  const overview = (quality.data?.overview ?? {}) as Row
  // 规则与症状标签都挂在 department 上，直接展示科室名，避免「科室 #7」这种半截信息
  const departmentNames = new Map(asArray(rules.data?.departments).map(d => [asNumber(d.id), asText(d.name, '未命名科室')]))

  return (
    <div className="space-y-3">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="evidence">
            <BookOpen className="h-3.5 w-3.5" />
            知识库审核、上传与 RRF 检索
          </TabsTrigger>
          <TabsTrigger value="rules">
            <ShieldAlert className="h-3.5 w-3.5" />
            红旗规则与症状映射
          </TabsTrigger>
          <TabsTrigger value="quality">
            <BarChart3 className="h-3.5 w-3.5" />
            分诊质量与人工复核 KPI
          </TabsTrigger>
        </TabsList>
        {!['evidence', 'rules', 'quality'].includes(tab) ? (
          <div className="mt-3">
            <EmptyState title="页面不存在" description="该治理工作台页面不存在，请从上方标签页选择要处理的工作。" />
          </div>
        ) : null}

        <TabsContent value="evidence" className="mt-3 space-y-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel>
              <PanelHeader title="RRF 混合检索在线验证（Vector + Bigram）" />
              <div className="space-y-3 p-4">
                <div className="flex gap-2">
                  <Input
                    aria-label="循证检索问题"
                    value={ragQuery}
                    onChange={e => setRagQuery(e.target.value)}
                    placeholder="输入症状或临床问题（如：胸痛 急性冠脉综合征）…"
                  />
                  <Button variant="primary" loading={ragSearching} disabled={ragSearching || !ragQuery.trim()} onClick={runRagSearch}>
                    <Search className="h-3.5 w-3.5" />
                    检索
                  </Button>
                </div>
                {ragSearched && !ragSearching && ragHits.length === 0 ? (
                  <EmptyState title="未检索到相关指南" description="换个症状或临床问题再试，或先在右侧录入指南并完成审核。" />
                ) : ragHits.length > 0 ? (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {ragHits.map((h, i) => (
                      <div key={i} className="rounded border border-signal-line bg-signal-wash/30 p-2.5 text-xs">
                        <div className="flex items-center justify-between font-semibold text-ink">
                          <span>{asText(h.source_title ?? h.title)}</span>
                          <Badge tone="signal">RRF {asText(h.score)}</Badge>
                        </div>
                        <p className="mt-1 text-[11px] text-ink-secondary">{asText(h.content)}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                title="录入或上传 TXT/MD 临床指南"
                action={
                  <>
                    <input
                      ref={fileRef}
                      aria-label="上传临床指南文件"
                      type="file"
                      accept=".txt,.md"
                      className="hidden"
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) void uploadDoc(f)
                      }}
                    />
                    <Button size="xs" loading={uploading} disabled={uploading} onClick={() => fileRef.current?.click()}>
                      <Upload className="h-3.5 w-3.5" />
                      上传 TXT/MD
                    </Button>
                  </>
                }
              />
              <div className="space-y-2 p-4">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Select aria-label="所属知识库" value={docForm.baseId} onChange={e => setDocForm(d => ({ ...d, baseId: e.target.value }))}>
                    {bases.map(b => (
                      <option key={asNumber(b.id)} value={asNumber(b.id)}>
                        {asText(b.name)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    aria-label="指南标题"
                    className="sm:col-span-2"
                    value={docForm.title}
                    onChange={e => setDocForm(d => ({ ...d, title: e.target.value }))}
                    placeholder="指南标题"
                  />
                </div>
                <Textarea
                  aria-label="指南正文摘要"
                  rows={3}
                  maxLength={200000}
                  value={docForm.content}
                  onChange={e => setDocForm(d => ({ ...d, content: e.target.value }))}
                  placeholder="输入循证医学指南正文摘要…"
                />
                <p className="text-[11px] text-ink-tertiary">录入正文不超过 20 万字；上传 TXT/MD 文件不超过 10 MB，提取正文同样不超过 20 万字。</p>
                <Button
                  variant="primary"
                  loading={addDoc.isPending}
                  disabled={!docForm.title.trim() || !docForm.content.trim() || addDoc.isPending || evidence.isError}
                  onClick={() => addDoc.mutate()}
                >
                  提交入库（待审）
                </Button>
              </div>
            </Panel>
          </div>

          <Panel>
            <PanelHeader title={evidence.isError ? '知识库文档列表' : `知识库文档列表（${docs.length} 篇）`} />
            <div className="space-y-2 p-4">
              {evidence.isLoading ? (
                <LoadingState />
              ) : evidence.isError ? (
                <ErrorState title="知识库文档加载失败" onRetry={() => void evidence.refetch()} />
              ) : docs.length === 0 ? (
                <EmptyState title="暂无知识库文档" description="在上方录入或上传指南后，文档会出现在这里等待审核。" />
              ) : (
                docs.map(d => {
                  const did = asNumber(d.id)
                  const st = asText(d.review_status)
                  const meta = reviewMeta[did] ?? {
                    org: asRawText(d.source_organization),
                    url: asRawText(d.source_url),
                    note: asRawText(d.review_note)
                  }
                  const sourceRecorded = Boolean(asRawText(d.source_organization) || asRawText(d.source_url))
                  const reviewReady = Boolean(meta.org.trim() && meta.url.trim() && meta.note.trim())
                  return (
                    <div key={did} className="rounded border border-line bg-raised p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-ink">{asText(d.title)}</span>
                        <div className="flex items-center gap-1.5">
                          <Badge tone={st === 'CLINICIAN_APPROVED' ? 'verified' : st === 'SOURCE_VERIFIED' ? 'signal' : 'caution'}>{humanStatus(st)}</Badge>
                          {asRawText(d.reviewed_by) ? <Badge tone="neutral">审核人：{asRawText(d.reviewed_by)}</Badge> : null}
                          {!sourceRecorded ? <Badge tone="caution">来源未记录</Badge> : null}
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Input
                          aria-label={`来源机构（${asText(d.title)}）`}
                          value={meta.org}
                          onChange={e => setReviewMeta(m => ({ ...m, [did]: { ...meta, org: e.target.value } }))}
                          placeholder="来源机构（审核必填）"
                        />
                        <Input
                          aria-label={`来源链接（${asText(d.title)}）`}
                          value={meta.url}
                          onChange={e => setReviewMeta(m => ({ ...m, [did]: { ...meta, url: e.target.value } }))}
                          placeholder="来源链接 URL（审核必填）"
                        />
                        <Input
                          aria-label={`审核意见（${asText(d.title)}）`}
                          value={meta.note}
                          onChange={e => setReviewMeta(m => ({ ...m, [did]: { ...meta, note: e.target.value } }))}
                          placeholder="审核意见（审核必填）"
                        />
                        <div className="flex gap-1.5">
                          <Button
                            size="xs"
                            variant="primary"
                            disabled={!reviewReady || reviewDoc.isPending}
                            loading={reviewDoc.isPending}
                            onClick={() => setReviewTarget({ doc: d, reviewStatus: 'CLINICIAN_APPROVED' })}
                          >
                            终审通过
                          </Button>
                          <Button
                            size="xs"
                            variant="critical"
                            loading={reviewDoc.isPending}
                            disabled={reviewDoc.isPending}
                            onClick={() => setReviewTarget({ doc: d, reviewStatus: 'PENDING_REVIEW' })}
                          >
                            退回待审
                          </Button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="rules" className="mt-3 space-y-3">
          {rules.isLoading ? (
            <LoadingState />
          ) : rules.isError ? (
            <ErrorState title="红旗规则与症状映射加载失败" onRetry={() => void rules.refetch()} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <MetricTile label="危急红旗规则" value={asArray(rules.data?.redFlags).length} tone="critical" />
                <MetricTile label="症状标签" value={asArray(rules.data?.symptoms).length} tone="signal" />
                <MetricTile label="症状科室映射" value={asArray(rules.data?.maps).length} tone="ai" />
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <Panel>
                  <PanelHeader
                    title={`危急红旗规则（${asArray(rules.data?.redFlags).length} 条）`}
                    subtitle="命中任一关键词即硬转急诊科，由规则引擎裁决，模型不得自行断言"
                  />
                  <div className="max-h-96 space-y-1.5 overflow-y-auto p-4 text-xs" tabIndex={0} role="region" aria-label="危急红旗规则列表">
                    {asArray(rules.data?.redFlags).map((rf, i) => {
                      const level = RED_FLAG_LEVELS[String(asNumber(rf.level))] ?? RED_FLAG_LEVELS['3']
                      return (
                        <div key={i} className="rounded border border-critical-line bg-critical-wash/30 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {/* 后端列名是 name，不是 rule_name；读错会把整串关键词当成标题 */}
                            <span className="font-semibold text-critical">{asText(rf.name ?? rf.rule_name, '未命名规则')}</span>
                            <Badge tone={level.tone}>{level.label}</Badge>
                          </div>
                          <div className="mt-1 text-[11px] text-ink-tertiary">触发词：{asText(rf.keywords, '未配置关键词')}</div>
                          <div className="mt-0.5 text-ink-secondary">{asText(rf.advice, '未配置处置建议')}</div>
                        </div>
                      )
                    })}
                  </div>
                </Panel>

                <Panel>
                  <PanelHeader title={`症状标签库（${asArray(rules.data?.symptoms).length} 个）`} subtitle="标签只表达症状与归属科室，不做诊断结论" />
                  <div className="max-h-96 space-y-1.5 overflow-y-auto p-4" tabIndex={0} role="region" aria-label="症状标签列表">
                    {asArray(rules.data?.symptoms).map((s, i) => (
                      <div key={i} className="flex items-start justify-between gap-2 rounded border border-line bg-raised px-2.5 py-1.5">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink">{asText(s.name)}</div>
                          <div className="text-[11px] text-ink-tertiary">{asText(s.description, '暂无描述')}</div>
                        </div>
                        <Badge tone="neutral">{departmentNames.get(asNumber(s.department_id)) ?? '待归属'}</Badge>
                      </div>
                    ))}
                  </div>
                </Panel>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="quality" className="mt-3 space-y-3">
          {quality.isLoading ? (
            <LoadingState />
          ) : quality.isError ? (
            <ErrorState title="分诊质量数据加载失败" onRetry={() => void quality.refetch()} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <MetricTile label="累计分诊建议" value={asText(overview.totalSuggestion ?? 0)} tone="signal" />
                <MetricTile label="命中已挂号比例" value={`${asText(overview.hitRate ?? 0)}%`} tone="verified" />
                <MetricTile label="红旗拦截数" value={asText(overview.redFlag ?? 0)} tone="critical" />
                <MetricTile label="待复核队列" value={asArray(quality.data?.manualReview).length} tone="caution" />
              </div>
              {asArray(quality.data?.manualReview).length === 0 ? (
                <EmptyState title="暂无积压人工复核" />
              ) : (
                <Panel>
                  <PanelHeader title={`待人工复核队列（${asArray(quality.data?.manualReview).length} 条）`} />
                  <div className="space-y-1.5 p-4 text-xs">
                    {asArray(quality.data?.manualReview).map((m, i) => (
                      <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-raised px-3 py-2">
                        <div>
                          <div className="font-semibold text-ink">
                            {asText(m.patient_name)} · {asText(m.department_name)}
                          </div>
                          <div className="text-[11px] text-ink-tertiary">
                            建议 #{asText(m.suggestion_id)} · 置信度 {asText(m.confidence)} · {asText(m.create_time)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {asNumber(m.red_flag) === 1 ? <Badge tone="critical">红旗</Badge> : null}
                          <Badge tone="caution">{humanStatus(asText(m.status))}</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </Panel>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={Boolean(reviewTarget)}
        onOpenChange={open => {
          if (!open) setReviewTarget(null)
        }}
        title={reviewTarget?.reviewStatus === 'CLINICIAN_APPROVED' ? '确认终审通过？' : '确认退回待审？'}
        description={
          reviewTarget
            ? reviewTarget.reviewStatus === 'CLINICIAN_APPROVED'
              ? `《${asText(reviewTarget.doc.title)}》终审通过后将进入临床分诊的循证召回。请确认来源机构、来源链接与审核意见均已按实际核验填写。`
              : `《${asText(reviewTarget.doc.title)}》将退回待审状态，在重新终审通过前不参与临床分诊的循证召回。`
            : undefined
        }
        confirmLabel={reviewTarget?.reviewStatus === 'CLINICIAN_APPROVED' ? '确认终审通过' : '确认退回待审'}
        danger={reviewTarget?.reviewStatus === 'PENDING_REVIEW'}
        loading={reviewDoc.isPending}
        onConfirm={() => {
          if (reviewTarget) reviewDoc.mutate({ docId: asNumber(reviewTarget.doc.id), reviewStatus: reviewTarget.reviewStatus })
        }}
      />
    </div>
  )
}
