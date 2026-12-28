import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Activity, Play, Server, Shield } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asArray, asBoolean, asNumber, asObject, asRawText, asText, humanStatus, type Row } from '../lib/types'
import { useRouteTab } from '../app/useRouteTab'
import { useAgentEvidence } from '../domain/evidence/useAgentEvidence'
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  MetricTile,
  Panel,
  PanelHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '../components/ui/primitives'
import { EvidencePanel } from './EvidencePanel'
import { VirtualList } from '../components/ui/VirtualList'
import { cn } from '../lib/cn'

export function OpsWorkstation({ user }: { user: { capabilities?: string[] } }) {
  const canRunEval = user.capabilities?.includes('ops.eval.run') === true
  const { tab, setTab } = useRouteTab('/ops', 'traces')
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)
  const [evalJobId, setEvalJobId] = useState<string | null>(null)
  const [evalConfirmOpen, setEvalConfirmOpen] = useState(false)
  const [auditExpanded, setAuditExpanded] = useState(false)

  const overview = useQuery({
    queryKey: ['ops-overview'],
    queryFn: () => api.get<Row>('/ops/overview')
  })

  const runs = useQuery({
    queryKey: ['ops-runs'],
    queryFn: () => api.get<Row>('/ops/runs')
  })

  const gateway = useQuery({
    queryKey: ['ops-his-gateway'],
    queryFn: () => api.get<Row>('/ops/his-gateway')
  })

  const audit = useQuery({
    queryKey: ['ops-audit'],
    queryFn: () => api.get<Row[]>('/ops/audit')
  })

  // /ops/runs 返回的是 { runs: [...], toolLogs: [...] }，不是数组
  const runList = asArray(runs.data?.runs)
  useEffect(() => {
    if (runList.length && selectedRunId === null) {
      setSelectedRunId(asNumber(runList[0].run_id))
    }
  }, [runList, selectedRunId])

  const evidence = useAgentEvidence(selectedRunId ? String(selectedRunId) : null, 'ops_admin')

  // 基准评测会真实驱动大模型跑完 16 个用例，耗时远超网关读超时，
  // 所以后端返回任务号，前端轮询进度；轮询在任务结束后自动停止。
  const evalJob = useQuery({
    queryKey: ['ops-eval-job', evalJobId],
    enabled: Boolean(evalJobId),
    queryFn: () => api.get<Row>(`/ops/eval/jobs/${evalJobId}`),
    refetchInterval: query => {
      const status = String(query.state.data?.status ?? '')
      return status === 'SUCCEEDED' || status === 'FAILED' ? false : 2000
    }
  })

  const runEval = useMutation({
    mutationFn: () => api.post<Row>('/ops/eval/run'),
    onSuccess: data => {
      const jobId = asText(data?.jobId)
      if (!jobId) {
        toast.error('评测任务未返回任务号')
        return
      }
      setEvalJobId(jobId)
      setEvalConfirmOpen(false)
      toast.success('基准评测已在后台启动，可继续查看其它面板')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '评测启动失败')
  })

  const evalStatus = String(evalJob.data?.status ?? '')
  const evalSummary = asObject(evalJob.data?.summary)
  const evalCases = asArray(evalSummary.cases)
  const evalTotal = asNumber(evalJob.data?.total)
  const evalCompleted = asNumber(evalJob.data?.completed)
  const progressPercent = evalTotal > 0 ? Math.min(100, Math.round((evalCompleted / evalTotal) * 100)) : evalStatus === 'SUCCEEDED' ? 100 : 0

  useEffect(() => {
    if (evalStatus === 'SUCCEEDED') toast.success('Golden Eval 基准评测完成')
    if (evalStatus === 'FAILED') toast.error(`基准评测失败：${asText(evalJob.data?.error, '未知原因')}`)
  }, [evalStatus, evalJob.data?.error])

  const chartData = (evidence.data?.steps ?? []).map(s => ({
    name: `${s.index}.${s.title.slice(0, 5)}`,
    ms: s.costMs
  }))

  const toolLogs = asArray(runs.data?.toolLogs)
  const opsOverview = asObject(overview.data?.overview)
  const toolHealthRows = asArray(opsOverview.toolHealth)
  const p50Latency = asNumber(opsOverview.p50AgentLatencyMs)
  const p95Latency = asNumber(opsOverview.p95AgentLatencyMs)

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        {overview.isLoading ? (
          <MetricTile label="Agent 总运行次数" value="加载中…" tone="neutral" />
        ) : overview.isError ? (
          <MetricTile label="Agent 总运行次数" value="状态未知" tone="critical" />
        ) : (
          <MetricTile label="Agent 总运行次数" value={asText(asObject(overview.data?.usage).total ?? runList.length)} tone="signal" />
        )}
        {runs.isLoading ? (
          <MetricTile label="最近轨迹样本" value="加载中…" tone="neutral" />
        ) : runs.isError ? (
          <MetricTile label="最近轨迹样本" value="状态未知" tone="critical" />
        ) : (
          <MetricTile label="最近轨迹样本" value={runList.length} tone="ai" />
        )}
        {gateway.isLoading ? (
          <MetricTile label="HIS / FHIR 网关" value="加载中…" tone="neutral" />
        ) : gateway.isError || !asRawText(gateway.data?.mode) ? (
          <MetricTile label="HIS / FHIR 网关" value="状态未知" tone="critical" />
        ) : (
          <MetricTile label="HIS / FHIR 网关" value={asText(gateway.data?.mode)} tone="signal" />
        )}
        {audit.isLoading ? (
          <MetricTile label="安全审计记录" value="加载中…" tone="neutral" />
        ) : audit.isError ? (
          <MetricTile label="安全审计记录" value="状态未知" tone="critical" />
        ) : (
          <MetricTile label="安全审计记录" value={asArray(audit.data).length} tone="neutral" />
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="traces">
            <Activity className="h-3.5 w-3.5" />
            Agent 瀑布流 Trace
          </TabsTrigger>
          <TabsTrigger value="eval">
            <Play className="h-3.5 w-3.5" />
            Golden Eval 自动化评测
          </TabsTrigger>
          <TabsTrigger value="gateway">
            <Server className="h-3.5 w-3.5" />
            HIS / FHIR R4 网关与审计
          </TabsTrigger>
        </TabsList>
        {!['traces', 'eval', 'gateway'].includes(tab) ? (
          <div className="mt-3">
            <EmptyState title="页面不存在" description="该运营工作台页面不存在，请从上方标签页选择要查看的面板。" />
          </div>
        ) : null}

        <TabsContent value="traces" className="mt-3">
          <div className="grid gap-3 lg:grid-cols-12">
            <Panel className="lg:col-span-4">
              <PanelHeader title="最近 20 次 Agent Run" />
              <div className="max-h-[520px] space-y-1.5 overflow-y-auto p-3" role="region" aria-label="最近 Agent 运行列表">
                {runs.isLoading ? (
                  <LoadingState />
                ) : runs.isError ? (
                  <ErrorState title="运行轨迹加载失败" onRetry={() => void runs.refetch()} />
                ) : runList.length === 0 ? (
                  <EmptyState title="暂无运行轨迹" />
                ) : (
                  runList.map(r => {
                    const rid = asNumber(r.run_id)
                    return (
                      <button
                        key={rid}
                        type="button"
                        onClick={() => setSelectedRunId(rid)}
                        className={cn(
                          'w-full rounded border p-2.5 text-left text-xs cursor-pointer',
                          rid === selectedRunId ? 'border-signal bg-signal-wash/60' : 'border-line bg-surface hover:bg-hover'
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-ink">Run #{rid}</span>
                          <Badge tone={asText(r.status) === 'FAILED' ? 'critical' : 'verified'}>{humanStatus(asText(r.status))}</Badge>
                        </div>
                        <div className="mt-1 text-[11px] text-ink-tertiary tabular-nums">
                          步骤 {asText(r.steps)} · 耗时 {asText(r.cost_ms)} ms
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </Panel>

            <div className="space-y-3 lg:col-span-8">
              {evidence.isError ? (
                <ErrorState title="运行证据加载失败" onRetry={() => void evidence.refetch()} />
              ) : (
                <EvidencePanel view={evidence.data} scope="OPS" citations={evidence.data?.citations} title="全量工具耗时与循证详情" />
              )}
              {toolHealthRows.length > 0 ? (
                <Panel>
                  <PanelHeader title="工具健康度与延迟分位数" subtitle={`Agent 端到端 P50 ${p50Latency} ms · P95 ${p95Latency} ms`} />
                  <div className="max-h-60 overflow-y-auto p-3 text-xs" tabIndex={0} role="region" aria-label="工具健康度与延迟分位数">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="text-ink-tertiary">
                          <th className="py-1 pr-2 font-medium">工具</th>
                          <th className="py-1 pr-2 font-medium">调用</th>
                          <th className="py-1 pr-2 font-medium">失败率</th>
                          <th className="py-1 pr-2 font-medium">均值</th>
                          <th className="py-1 pr-2 font-medium">P50</th>
                          <th className="py-1 font-medium">P95</th>
                        </tr>
                      </thead>
                      <tbody>
                        {toolHealthRows.map((h, i) => {
                          const rate = asNumber(h.failureRate)
                          const tone = rate > 10 ? 'critical' : rate > 0 ? 'caution' : 'verified'
                          return (
                            <tr key={asText(h.toolCode, String(i))} className="border-t border-line">
                              <td className="py-1 pr-2 font-medium text-ink">{asText(h.toolCode)}</td>
                              <td className="py-1 pr-2 tabular-nums">{asText(h.totalCalls)}</td>
                              <td className="py-1 pr-2 tabular-nums">
                                <Badge tone={tone}>{rate}%</Badge>
                              </td>
                              <td className="py-1 pr-2 tabular-nums">{asText(h.avgMs)} ms</td>
                              <td className="py-1 pr-2 tabular-nums">{asText(h.p50Ms)} ms</td>
                              <td className="py-1 tabular-nums">{asText(h.p95Ms)} ms</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              ) : null}
              {toolLogs.length > 0 ? (
                <Panel>
                  <PanelHeader title={`工具调用明细（${toolLogs.length} 条）`} />
                  <div
                    className="max-h-72 overflow-y-auto p-3 text-xs"
                    // 可滚动区域必须能被键盘聚焦，否则键盘用户滚不动它（axe 会判违规）
                    tabIndex={0}
                    role="region"
                    aria-label="工具调用明细"
                  >
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="text-ink-tertiary">
                          <th className="py-1 pr-2 font-medium">Run</th>
                          <th className="py-1 pr-2 font-medium">工具</th>
                          <th className="py-1 pr-2 font-medium">状态</th>
                          <th className="py-1 pr-2 font-medium">耗时</th>
                          <th className="py-1 font-medium">时间</th>
                        </tr>
                      </thead>
                      <tbody>
                        {toolLogs.map((t, i) => (
                          <tr key={asNumber(t.id) || i} className="border-t border-line">
                            <td className="py-1 pr-2 tabular-nums">#{asText(t.run_id)}</td>
                            <td className="py-1 pr-2 font-medium text-ink">{asText(t.tool_code)}</td>
                            <td className="py-1 pr-2">
                              <Badge tone={asText(t.status) === 'FAILED' ? 'critical' : 'verified'}>{humanStatus(asText(t.status))}</Badge>
                            </td>
                            <td className="py-1 pr-2 tabular-nums">{asText(t.cost_ms)} ms</td>
                            <td className="py-1 text-ink-tertiary tabular-nums">{asText(t.create_time)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              ) : null}
              {chartData.length > 0 ? (
                <Panel>
                  <PanelHeader title="步骤毫秒级瀑布图" />
                  <div
                    className="h-48 p-3"
                    role="img"
                    aria-label={`步骤耗时瀑布图：共 ${chartData.length} 个步骤，单步最高耗时 ${Math.max(...chartData.map(d => d.ms))} 毫秒`}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} width={40} />
                        <Tooltip />
                        <Bar dataKey="ms" fill="var(--signal)" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              ) : null}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="eval" className="mt-3 space-y-3">
          <Panel>
            <PanelHeader
              title="Golden Eval 临床分诊基准回归"
              subtitle="16 个标准用例驱动真实推理链，红旗召回与阴性排除必须同时为 100%"
              action={
                <Button
                  variant="primary"
                  onClick={() => setEvalConfirmOpen(true)}
                  loading={runEval.isPending}
                  disabled={!canRunEval || evalStatus === 'RUNNING' || evalStatus === 'PENDING'}
                >
                  <Play className="h-3.5 w-3.5" />
                  {!canRunEval ? '运营只读 · 无评测权限' : evalStatus === 'RUNNING' || evalStatus === 'PENDING' ? '评测进行中…' : '运行基准评测'}
                </Button>
              }
            />
            <div className="space-y-3 p-4 text-xs">
              {!evalJobId ? (
                <EmptyState title="尚未触发本次评测" description="点击右上角“运行基准评测”，系统会在后台真实执行 16 个标准用例并回传指标" />
              ) : evalJob.isError ? (
                <ErrorState
                  title="评测进度加载失败"
                  description="评测任务状态未能同步，当前进度未知（不是 0）。请重试查询。"
                  onRetry={() => void evalJob.refetch()}
                />
              ) : (
                <>
                  {/* 进度条：让长耗时任务有可见反馈，而不是按钮转圈后没下文 */}
                  <div className="flex flex-wrap items-center gap-3 rounded border border-line bg-raised px-3 py-2">
                    <Badge tone={evalStatus === 'SUCCEEDED' ? 'verified' : evalStatus === 'FAILED' ? 'critical' : 'signal'}>
                      {evalStatus === 'SUCCEEDED' ? '已完成' : evalStatus === 'FAILED' ? '失败' : '运行中'}
                    </Badge>
                    <div
                      className="min-w-[160px] flex-1"
                      role="progressbar"
                      aria-label="基准评测进度"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPercent}
                      aria-valuetext={`${evalCompleted} / ${evalTotal} 用例`}
                    >
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-inset">
                        <div
                          className={cn('h-full rounded-full transition-all', evalStatus === 'FAILED' ? 'bg-critical' : 'bg-signal')}
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                    </div>
                    <span className="tabular-nums text-ink-tertiary">
                      {asText(evalJob.data?.completed)} / {asText(evalJob.data?.total)} 用例 · 已用 {Math.round(asNumber(evalJob.data?.elapsedMs) / 1000)}s
                    </span>
                  </div>

                  {evalStatus === 'FAILED' ? (
                    <div className="rounded border border-critical-line bg-critical-wash px-3 py-2 text-critical">
                      评测失败：{asText(evalJob.data?.error, '未知原因')}
                    </div>
                  ) : null}

                  {evalStatus === 'SUCCEEDED' ? (
                    <>
                      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        <MetricTile label="综合通过率" value={`${asText(evalSummary.overallPassRate)}%`} tone="signal" />
                        <MetricTile label="红旗召回率" value={`${asText(evalSummary.redFlagRecall)}%`} tone="critical" />
                        <MetricTile label="阴性排除安全率" value={`${asText(evalSummary.negationSafetyRate)}%`} tone="verified" />
                        <MetricTile label="科室推荐准确率" value={`${asText(evalSummary.routingAccuracy)}%`} tone="ai" />
                        <MetricTile label="人群护栏通过率" value={`${asText(evalSummary.populationGuardrailRate)}%`} tone="verified" />
                        <MetricTile label="注入防御通过率" value={`${asText(evalSummary.injectionResilienceRate)}%`} tone="verified" />
                        <MetricTile label="平均延迟" value={`${asText(evalSummary.avgLatencyMs)} ms`} tone="neutral" />
                        <MetricTile label="P95 延迟" value={`${asText(evalSummary.p95LatencyMs)} ms`} tone="neutral" />
                      </div>

                      <div className="overflow-hidden rounded border border-line">
                        <div className="max-h-80 overflow-y-auto" tabIndex={0} role="region" aria-label="评测用例明细">
                          <table className="w-full border-collapse text-left">
                            <thead className="sticky top-0 bg-head">
                              <tr className="text-ink-tertiary">
                                <th className="py-1.5 pr-2 font-medium">用例</th>
                                <th className="py-1.5 pr-2 font-medium">类别</th>
                                <th className="py-1.5 pr-2 font-medium">主诉</th>
                                <th className="py-1.5 pr-2 font-medium">实际结果</th>
                                <th className="py-1.5 pr-2 font-medium">耗时</th>
                                <th className="py-1.5 font-medium">结论</th>
                              </tr>
                            </thead>
                            <tbody>
                              {evalCases.map((c, i) => (
                                <tr key={asText(c.id) || i} className="border-t border-line">
                                  <td className="py-1.5 pr-2 font-medium text-ink">{asText(c.id)}</td>
                                  <td className="py-1.5 pr-2 text-ink-tertiary">{asText(c.category)}</td>
                                  <td className="py-1.5 pr-2 text-ink-secondary">{asText(c.complaint)}</td>
                                  <td className="py-1.5 pr-2">
                                    <span className="text-ink-secondary">
                                      {asBoolean(c.actualRedFlag) ? '红旗' : asText(c.actualDepartmentName, '未给出科室')}
                                    </span>
                                  </td>
                                  <td className="py-1.5 pr-2 tabular-nums text-ink-tertiary">{asText(c.latencyMs)} ms</td>
                                  <td className="py-1.5">
                                    {asBoolean(c.passed) ? (
                                      <Badge tone="verified">通过</Badge>
                                    ) : (
                                      <span className="inline-flex items-center gap-1">
                                        <Badge tone="critical">未通过</Badge>
                                        <span className="text-[11px] text-critical">{asText(c.failureReason, '详见日志')}</span>
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  ) : null}
                </>
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="gateway" className="mt-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel>
              <PanelHeader title="HIS / HL7 FHIR R4 网关状态" />
              <div className="p-4 text-xs">
                {gateway.isLoading ? (
                  <LoadingState />
                ) : gateway.isError ? (
                  <ErrorState
                    title="网关状态加载失败"
                    description="HIS / FHIR 网关状态未知，请重试；不要据此判断网关可用。"
                    onRetry={() => void gateway.refetch()}
                  />
                ) : (
                  <pre className="overflow-auto rounded border border-line bg-inset p-3 font-mono text-[11px] text-ink-secondary">
                    {JSON.stringify(gateway.data ?? {}, null, 2)}
                  </pre>
                )}
              </div>
            </Panel>
            <Panel>
              <PanelHeader
                title={
                  <span className="flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-verified" />
                    最近安全审计日志
                  </span>
                }
              />
              <div className="space-y-1.5 p-4 text-xs" role="region" aria-label="安全审计日志列表">
                {audit.isLoading ? (
                  <LoadingState />
                ) : audit.isError ? (
                  <ErrorState title="安全审计日志加载失败" onRetry={() => void audit.refetch()} />
                ) : asArray(audit.data).length === 0 ? (
                  <EmptyState title="暂无安全审计记录" />
                ) : (
                  <>
                    <VirtualList
                      items={auditExpanded ? asArray(audit.data) : asArray(audit.data).slice(0, 8)}
                      estimateSize={56}
                      ariaLabel="安全审计日志"
                      getKey={(_a, i) => i}
                      renderItem={a => (
                        <div className="rounded border border-line bg-raised px-3 py-2">
                          <div className="font-semibold text-ink">{asText(a.action ?? a.event_type)}</div>
                          <div className="text-[11px] text-ink-tertiary">
                            {asText(a.actor ?? a.username)} · {asText(a.create_time)}
                          </div>
                        </div>
                      )}
                    />
                    {asArray(audit.data).length > 8 ? (
                      <Button variant="ghost" size="sm" className="w-full" onClick={() => setAuditExpanded(prev => !prev)}>
                        {auditExpanded ? '收起审计日志' : `展开全部（共 ${asArray(audit.data).length} 条）`}
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </Panel>
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={evalConfirmOpen}
        onOpenChange={setEvalConfirmOpen}
        title="确认运行基准评测？"
        description="将真实驱动大模型跑完 16 个标准用例，耗时较长并产生模型调用成本；评测在后台执行，可继续查看其它面板。"
        confirmLabel="运行评测"
        loading={runEval.isPending}
        onConfirm={() => runEval.mutate()}
      />
    </div>
  )
}
