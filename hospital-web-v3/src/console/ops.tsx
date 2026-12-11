import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Activity, Clock, Cpu, Flag, Gauge, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import type { Row, User } from '../lib/types'
import { useAgentEvidence } from '../domain/evidence'
import { Button, Empty, ErrorState, Key, Loading, Micro, Metric, Pill, Section, Spinner } from './primitives'
import { ConclusionClaim, FailureNotice, RunClaims } from './evidence'
import { Outline, Spine, SpineToggle, Workspace } from './shell'
import { clockTime, isOn, msLabel, num, prettyJson, relTime, text } from './format'
import { runStatusLabel } from './labels'
import { useHotkeys, useNow } from './theme'
import type { OutlineItem } from './shell'

/* ============================================================================
   运营 · Agent 运行流
   一次运行 = 一条可追溯的记录。左边是流，右边是这次运行到底做了什么。
   ========================================================================== */

type RunsPayload = { runs: Row[]; toolLogs: Row[] }

export function OpsConsole({ user }: { user: User }) {
  const now = useNow()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [spineOpen, setSpineOpen] = useState(false)

  const runs = useQuery({
    queryKey: ['ops', 'runs', 'console'],
    queryFn: () => api.get<RunsPayload>('/ops/runs'),
    refetchInterval: 15_000
  })

  const rows = runs.data?.runs ?? []
  const selected = useMemo(() => rows.find(row => num(row.run_id) === selectedId) ?? null, [rows, selectedId])

  /**
   * 首次进入时没有选中项，但界面已经在展示第一条运行的证据与追踪。
   * 概要用 selected 就会显示「状态未知 / 步骤数 —」，和下面的真实数据自相矛盾。
   * 所以概要一律读 active —— 它必然等于界面正在展示的那一条。
   */
  const active = selected ?? rows[0] ?? null
  const activeId = active ? num(active.run_id) : undefined
  const runId = activeId !== undefined ? String(activeId) : null

  const trace = useQuery({
    queryKey: ['ops', 'trace', runId],
    enabled: Boolean(runId),
    queryFn: () => api.get<Row>(`/ops/runs/${runId}/trace`)
  })
  const evidence = useAgentEvidence(runId, 'ops_admin')

  const move = (delta: number) => {
    if (!rows.length) return
    const index = rows.findIndex(row => num(row.run_id) === activeId)
    const next = Math.min(Math.max(index + delta, 0), rows.length - 1)
    const id = num(rows[next]?.run_id)
    if (id !== undefined) setSelectedId(id)
  }

  useHotkeys(useMemo(() => ({ j: () => move(1), k: () => move(-1) }), [rows, activeId]))

  const stats = useMemo(() => {
    const total = rows.length
    const failed = rows.filter(row => text(row.status) === 'FAILED').length
    const redFlag = rows.filter(row => isOn(row.red_flag)).length
    const costs = rows.map(row => num(row.cost_ms)).filter((value): value is number => value !== undefined)
    const avg = costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : undefined
    return { total, failed, redFlag, avg }
  }, [rows])

  const outline: OutlineItem[] = [
    { id: 'ops-summary', label: '运行概要', tone: 'signal' },
    { id: 'ops-evidence', label: 'Agent 证据' },
    { id: 'ops-trace', label: '步骤 Trace' },
    { id: 'ops-tools', label: '工具调用' }
  ]

  return (
    <Workspace
      spine={
        <Spine title="最近运行" count={rows.length} mobileOpen={spineOpen} onMobileClose={() => setSpineOpen(false)}>
          {runs.isLoading ? (
            <Loading label="正在加载运行记录" rows={6} />
          ) : runs.isError ? (
            <ErrorState message={(runs.error as Error)?.message ?? '未知错误'} onRetry={() => void runs.refetch()} />
          ) : rows.length === 0 ? (
            <Empty icon={<Activity />} title="还没有运行记录" desc="患者完成一次预问诊后，运行会出现在这里。" />
          ) : (
            rows.map(row => {
              const id = num(row.run_id)
              const isActive = id === activeId
              const failed = text(row.status) === 'FAILED'
              return (
                <button
                  key={String(id)}
                  type="button"
                  className="cx-case"
                  data-active={isActive ? 'true' : 'false'}
                  onClick={() => {
                    if (id !== undefined) setSelectedId(id)
                    setSpineOpen(false)
                  }}
                >
                  <div className="cx-case-top">
                    <span className="cx-case-name t-num">run #{text(row.run_id)}</span>
                    <span className="cx-case-id">{clockTime(row.create_time) ?? ''}</span>
                  </div>
                  <div className="cx-case-line">
                    <span className="t-truncate">{text(row.department) ?? '未产出科室'}</span>
                    <span className="ghost" style={{ marginLeft: 'auto' }}>{msLabel(num(row.cost_ms)) ?? '—'}</span>
                  </div>
                  <div className="cx-case-flags">
                    <Pill tone={failed ? 'critical' : 'verified'} noDot>
                      {failed ? '失败' : text(row.status) === 'RUNNING' ? '运行中' : '成功'}
                    </Pill>
                    <Pill variant="outline" noDot>{text(row.steps) ?? '0'} 步</Pill>
                    {isOn(row.red_flag) ? (
                      <Pill tone="critical" noDot>
                        <Flag style={{ width: 8, height: 8 }} aria-hidden="true" />
                        红旗
                      </Pill>
                    ) : null}
                  </div>
                </button>
              )
            })
          )}
        </Spine>
      }
      outline={<Outline items={outline} />}
      main={
        <div className="cx-main-inner">
          <header style={{ marginBottom: 'var(--s7)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s4)', marginBottom: 'var(--s4)' }}>
              <SpineToggle onClick={() => setSpineOpen(true)} label="打开运行列表" />
              <h1 className="t-title">Agent 运行流</h1>
              <span className="t-meta" style={{ marginLeft: 'auto' }}>
                每 15 秒刷新 · {clockTime(new Date())}
              </span>
            </div>

            <div className="cx-metrics">
              <Metric label="近 20 次运行" value={stats.total} />
              <Metric
                label="失败运行"
                value={stats.failed}
                sub={stats.total ? `占 ${Math.round((stats.failed / stats.total) * 100)}%` : '—'}
              />
              <Metric label="红旗命中" value={stats.redFlag} />
              <Metric label="平均耗时" value={msLabel(stats.avg) ?? '—'} />
            </div>
          </header>

          {!runId ? (
            <Empty icon={<Activity />} title="选一次运行查看详情" desc="左侧是最近 20 次 Agent 运行。" />
          ) : (
            <>
              <Section id="ops-summary" index="01" title="运行概要" aside={<Pill tone="info" variant="outline" noDot>run #{runId}</Pill>}>
                <div className="cx-vitals">
                  <VitalBox label="运行状态" value={runStatusLabel(text(active?.status))} />
                  <VitalBox label="步骤数" value={text(active?.steps) ?? '—'} />
                  <VitalBox label="总耗时" value={msLabel(num(active?.cost_ms)) ?? '—'} />
                  <VitalBox label="产出科室" value={text(active?.department) ?? '未产出'} />
                  <VitalBox label="关联医生" value={text(active?.doctor) ?? '未指派'} />
                  <VitalBox label="开始时间" value={relTime(active?.create_time, now) ?? '时间未知'} />
                </div>
              </Section>

              <Section id="ops-evidence" index="02" title="Agent 证据">
                {evidence.isLoading ? (
                  <Loading label="正在取证据" rows={2} />
                ) : evidence.data ? (
                  <>
                    <FailureNotice view={evidence.data} />
                    <div style={{ marginTop: evidence.data.failure.kind === 'OK' ? 0 : 'var(--s5)' }}>
                      <ConclusionClaim view={evidence.data} />
                    </div>
                    <Micro style={{ marginTop: 'var(--s7)', marginBottom: 'var(--s4)' }}>逐项核验</Micro>
                    <RunClaims view={evidence.data} scope="OPS" />
                  </>
                ) : (
                  <Empty
                    compact
                    icon={<AlertTriangle />}
                    title="这次运行没有证据记录"
                    desc="可能是运行在写入步骤前就中断了，也可能是接口只返回了空结构。"
                  />
                )}
              </Section>

              <Section id="ops-trace" index="03" title="步骤 Trace">
                <TraceSection
                  trace={trace.data}
                  claimedSteps={num(active?.steps)}
                  loading={trace.isLoading}
                  error={trace.isError ? (trace.error as Error)?.message : undefined}
                />
              </Section>

              <Section id="ops-tools" index="04" title="工具调用">
                <ToolLogs trace={trace.data} />
              </Section>

              <GoldenEvalSection />
            </>
          )}
        </div>
      }
    />
  )
}

function GoldenEvalSection() {
  const evalRun = useMutation({
    mutationFn: () => api.post<Row>('/ops/eval/run'),
    onSuccess: res => toast.success(`Golden Eval 完成：通过率 ${text(res?.overallPassRate) ?? '0'}%（红旗召回 ${text(res?.redFlagRecall) ?? '0'}%）`),
    onError: err => toast.error((err as Error)?.message || 'Golden Eval 执行失败')
  })
  const data = (evalRun.data ?? null) as Row | null
  const cases = Array.isArray(data?.cases) ? (data.cases as Row[]) : []
  return (
    <Section
      id="ops-eval"
      index="05"
      title="Golden Eval 自动化评测"
      aside={
        <Button size="sm" variant="primary" disabled={evalRun.isPending} onClick={() => evalRun.mutate()}>
          {evalRun.isPending ? <Spinner /> : <Activity />}
          {evalRun.isPending ? '正在评测 16 项基准…' : '运行 Golden Eval'}
        </Button>
      }
    >
      {!data ? (
        <Empty compact icon={<Activity />} title="尚未触发本次评测" desc="点击右上角「运行 Golden Eval」，在独立回滚事务中对 16 项临床安全基准进行实时验证。" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s4)' }}>
          <div className="cx-vitals">
            <VitalBox label="综合通过率" value={`${text(data.overallPassRate) ?? '0'}% (${text(data.passedCases) ?? '0'}/${text(data.totalCases) ?? '0'})`} />
            <VitalBox label="红旗急症召回" value={`${text(data.redFlagRecall) ?? '0'}%`} />
            <VitalBox label="阴性排除安全" value={`${text(data.negationSafetyRate) ?? '0'}%`} />
            <VitalBox label="平均 / P95 延迟" value={`${text(data.avgLatencyMs) ?? '0'} / ${text(data.p95LatencyMs) ?? '0'} ms`} />
          </div>
          {cases.slice(0, 8).map(c => (
            <div key={String(c.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--s3)', padding: 'var(--s3) var(--s4)', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)' }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: 'var(--fs-sm)' }}>{text(c.id)} · {text(c.category)}</strong>
                <div className="t-meta">{text(c.complaint)}</div>
              </div>
              <Pill tone={c.passed ? 'verified' : 'critical'} noDot>{c.passed ? '通过' : '未通过'}</Pill>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function VitalBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="cx-vital">
      <div className="cx-vital-label">{label}</div>
      <div className="cx-vital-value" style={{ fontSize: 'var(--fs-base)' }}>{value}</div>
    </div>
  )
}

function TraceSection({
  trace,
  claimedSteps,
  loading,
  error
}: {
  trace?: Row
  claimedSteps?: number
  loading: boolean
  error?: string
}) {
  if (loading) return <Loading label="正在加载 Trace" rows={4} />
  if (error) return <ErrorState message={error} />
  if (!trace) return <Empty compact icon={<Terminal />} title="没有 Trace 数据" desc="这次运行没有留下步骤记录。" />

  const steps = Array.isArray(trace.steps) ? (trace.steps as Row[]) : []
  if (!steps.length) {
    // 运行表记着 N 步、明细表却是空的——这是真实存在的不一致，要说出来，不能含糊成「没有数据」
    return (
      <Empty
        compact
        icon={<Terminal />}
        title="暂无步骤明细"
        desc={
          claimedSteps
            ? `运行记录显示共 ${claimedSteps} 步，但当前未记录到完整步骤快照（可能在中途中断或降级跳过）。`
            : '本次运行未经过工具调用步骤。'
        }
      />
    )
  }
  const total = steps.reduce((sum, step) => sum + (num(step.cost_ms) ?? 0), 0)
  const max = Math.max(...steps.map(step => num(step.cost_ms) ?? 0), 1)
  let cursor = 0

  return (
    <div>
      <Micro style={{ marginBottom: 'var(--s4)' }}>耗时占比 · 共 {msLabel(total) ?? '—'}</Micro>
      <div className="cx-waterfall" style={{ marginBottom: 'var(--s7)' }}>
        {steps.map(step => {
          const cost = num(step.cost_ms) ?? 0
          const offset = (cursor / Math.max(total, 1)) * 100
          cursor += cost
          return (
            <div className="cx-wf-row" key={String(step.id)}>
              <span className="t-truncate t-num">轮 {text(step.step_index) ?? '—'}</span>
              <span className="cx-wf-track" aria-hidden="true">
                <span
                  className="cx-wf-bar"
                  style={{ left: `${offset}%`, width: `${Math.max((cost / Math.max(total, 1)) * 100, (cost / max) * 2)}%` }}
                />
              </span>
              <span className="cx-step-cost" style={{ textAlign: 'right' }}>{msLabel(cost) ?? '—'}</span>
            </div>
          )
        })}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s4)' }}>
        {steps.map(step => (
          <div className="cx-panel" key={String(step.id)} style={{ padding: 'var(--s5)' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--s3)', marginBottom: 'var(--s3)' }}>
              <span className="t-num faint">轮 {text(step.step_index) ?? '—'}</span>
              {text(step.tool_code) ? <Pill tone="signal" noDot>{text(step.tool_code)}</Pill> : <Pill variant="outline" noDot>模型推理</Pill>}
              <span className="cx-step-cost" style={{ marginLeft: 'auto' }}>{msLabel(num(step.cost_ms)) ?? '—'}</span>
            </div>
            {text(step.thought) ? (
              <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--ink-secondary)', lineHeight: 'var(--lh-body)' }}>
                {text(step.thought)}
              </p>
            ) : null}
            {(text(step.input_json) ?? text(step.output_json)) ? (
              <details style={{ marginTop: 'var(--s3)' }}>
                <summary className="cx-help" style={{ cursor: 'pointer', color: 'var(--ink-tertiary)', listStyle: 'none' }}>
                  入参 / 出参
                </summary>
                <div style={{ display: 'grid', gap: 'var(--s3)', marginTop: 'var(--s3)' }}>
                  {text(step.input_json) ? <Pre label="输入" value={prettyJson(text(step.input_json))} /> : null}
                  {text(step.output_json) ? <Pre label="输出" value={prettyJson(text(step.output_json))} /> : null}
                </div>
              </details>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function Pre({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <div className="cx-deep-block-title">{label}</div>
      <pre
        className="t-num"
        style={{
          margin: 0,
          padding: 'var(--s4)',
          background: 'var(--surface-inset)',
          border: '1px solid var(--line)',
          borderRadius: 'var(--r-sm)',
          fontSize: 'var(--fs-micro)',
          lineHeight: 1.6,
          overflowX: 'auto',
          color: 'var(--ink-secondary)'
        }}
      >
        {value ?? ''}
      </pre>
    </div>
  )
}

function ToolLogs({ trace }: { trace?: Row }) {
  const logs = Array.isArray(trace?.toolLogs) ? (trace?.toolLogs as Row[]) : []
  if (!logs.length) {
    return <Empty compact icon={<Cpu />} title="没有工具调用日志" desc="这次运行没有经过 MCP 工具层。" />
  }
  return (
    <div className="cx-steps">
      {logs.map(log => {
        const failed = text(log.status) === 'FAILED'
        return (
          <div className="cx-step" key={String(log.id)} data-failed={failed ? 'true' : undefined}>
            <span className="cx-step-idx">{text(log.tool_code) ?? '—'}</span>
            <span className="cx-step-title">
              {failed ? '调用失败' : '调用成功'}
              {text(log.error_message) ? <span className="faint"> · {text(log.error_message)}</span> : null}
            </span>
            <span className="cx-step-cost">{msLabel(num(log.cost_ms)) ?? '—'}</span>
          </div>
        )
      })}
    </div>
  )
}

export { Clock, Gauge, Key }
