import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Activity, Play, Server, Shield } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { asArray, asNumber, asText, humanStatus, type Row } from '../lib/types'
import { useAgentEvidence } from '../domain/evidence/useAgentEvidence'
import { Badge, Button, EmptyState, LoadingState, MetricTile, Panel, PanelHeader, Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/primitives'
import { EvidencePanel } from './EvidencePanel'
import { cn } from '../lib/cn'

export function OpsWorkstation() {
  const [tab, setTab] = useState('traces')
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)
  const [evalRes, setEvalRes] = useState<Row | null>(null)

  const overview = useQuery({
    queryKey: ['ops-overview'],
    queryFn: () => api.get<Row>('/ops/overview')
  })

  const runs = useQuery({
    queryKey: ['ops-runs'],
    queryFn: () => api.get<Row[]>('/ops/runs')
  })

  const gateway = useQuery({
    queryKey: ['ops-his-gateway'],
    queryFn: () => api.get<Row>('/ops/his-gateway')
  })

  const audit = useQuery({
    queryKey: ['ops-audit'],
    queryFn: () => api.get<Row[]>('/ops/audit')
  })

  const runList = asArray(runs.data)
  useEffect(() => {
    if (runList.length && selectedRunId === null) {
      setSelectedRunId(asNumber(runList[0].id))
    }
  }, [runList, selectedRunId])

  const evidence = useAgentEvidence(selectedRunId ? String(selectedRunId) : null, 'ops_admin')

  const runEval = useMutation({
    mutationFn: () => api.post<Row>('/ops/eval/run'),
    onSuccess: data => {
      setEvalRes(data)
      toast.success('Golden Eval 自动化基准评测完成')
    },
    onError: err => toast.error(err instanceof Error ? err.message : '评测执行失败')
  })

  const chartData = (evidence.data?.steps ?? []).map(s => ({
    name: `${s.index}.${s.title.slice(0, 5)}`,
    ms: s.costMs
  }))

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <MetricTile label="Agent 总运行次数" value={asText(overview.data?.totalRuns ?? runList.length)} tone="signal" />
        <MetricTile label="最近轨迹样本" value={runList.length} tone="ai" />
        <MetricTile label="HIS / FHIR 网关" value={asText(gateway.data?.status ?? 'UP')} tone="verified" />
        <MetricTile label="安全审计记录" value={asArray(audit.data).length} tone="neutral" />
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

        <TabsContent value="traces" className="mt-3">
          <div className="grid gap-3 lg:grid-cols-12">
            <Panel className="lg:col-span-4">
              <PanelHeader title="最近 20 次 Agent Run" />
              <div className="max-h-[520px] space-y-1.5 overflow-y-auto p-3">
                {runs.isLoading ? (
                  <LoadingState />
                ) : runList.length === 0 ? (
                  <EmptyState title="暂无运行轨迹" />
                ) : (
                  runList.map(r => {
                    const rid = asNumber(r.id)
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
              <EvidencePanel view={evidence.data} scope="OPS" citations={evidence.data?.citations} title="全量工具耗时与循证详情" />
              {chartData.length > 0 ? (
                <Panel>
                  <PanelHeader title="步骤毫秒级瀑布图" />
                  <div className="h-48 p-3">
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

        <TabsContent value="eval" className="mt-3">
          <Panel>
            <PanelHeader
              title="Golden Eval 临床分诊基准回归"
              subtitle="基于事务回滚沙箱执行标准病例集，验证红旗拦截率、科室命中率与工具合规性"
              action={
                <Button variant="primary" onClick={() => runEval.mutate()} loading={runEval.isPending}>
                  <Play className="h-3.5 w-3.5" />
                  运行基准评测
                </Button>
              }
            />
            <div className="p-4 text-xs">
              {!evalRes ? (
                <EmptyState title="尚未触发本次评测" description="点击右上角“运行基准评测”实时校验智能体推理质量" />
              ) : (
                <pre className="overflow-auto rounded border border-line bg-inset p-3 font-mono text-[11px] text-ink-secondary">
                  {JSON.stringify(evalRes, null, 2)}
                </pre>
              )}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="gateway" className="mt-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <Panel>
              <PanelHeader title="HIS / HL7 FHIR R4 网关状态" />
              <div className="p-4 text-xs">
                <pre className="overflow-auto rounded border border-line bg-inset p-3 font-mono text-[11px] text-ink-secondary">
                  {JSON.stringify(gateway.data ?? {}, null, 2)}
                </pre>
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
              <div className="max-h-72 space-y-1.5 overflow-y-auto p-4 text-xs">
                {asArray(audit.data).map((a, i) => (
                  <div key={i} className="rounded border border-line bg-raised px-3 py-2">
                    <div className="font-semibold text-ink">{asText(a.action ?? a.event_type)}</div>
                    <div className="text-[11px] text-ink-tertiary">{asText(a.actor ?? a.username)} · {asText(a.create_time)}</div>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
