import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, AlertTriangle, Bot, CheckCircle2, Clock3, Layers, ShieldAlert, Wrench } from 'lucide-react'
import { api } from '../../lib/api'
import { asBoolean, asNumber, asObject, asRows, asText, dateText, type Row } from '../../lib/types'
import { EmptyState, Panel, QueryState, SectionHeading, StatusPill } from '../Primitives'

function formatJson(raw: unknown) {
  const text = asText(raw, '')
  if (!text) return '（无内容）'
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

export function AgentTraceWaterfall({ runId }: { runId: number | null }) {
  const traceQuery = useQuery({
    queryKey: ['ops', 'run-trace', runId],
    enabled: Boolean(runId),
    queryFn: () => api.get<Row>(`/ops/runs/${runId}/trace`)
  })
  const [selectedStepId, setSelectedStepId] = useState<number | null>(null)

  const data = asObject(traceQuery.data)
  const run = asObject(data.run)
  const steps = asRows(data.steps)
  const toolLogs = asRows(data.toolLogs)
  const suggestion = asObject(data.suggestion)
  const summary = asObject(data.summary)

  useEffect(() => {
    setSelectedStepId(steps.length ? asNumber(steps[0].id) : null)
  }, [runId, steps.length])

  const logByStepId = useMemo(() => {
    const map = new Map<number, Row>()
    for (const log of toolLogs) {
      const sid = asNumber(log.step_id, 0)
      if (sid > 0) map.set(sid, log)
    }
    return map
  }, [toolLogs])

  const turns = useMemo(() => {
    const groups = new Map<number, Row[]>()
    for (const step of steps) {
      const idx = asNumber(step.step_index, 1)
      const list = groups.get(idx) || []
      list.push(step)
      groups.set(idx, list)
    }
    const totalMs = Math.max(asNumber(summary.totalMs, 1), 1)
    let cursorMs = 0
    return Array.from(groups.entries()).map(([turnIndex, turnSteps]) => {
      const turnMaxMs = Math.max(...turnSteps.map(s => asNumber(s.cost_ms, 0)), 1)
      const startPct = Math.min(92, Math.round((cursorMs / totalMs) * 100))
      cursorMs += turnMaxMs
      return { turnIndex, turnSteps, turnMaxMs, startPct, totalMs }
    })
  }, [steps, summary.totalMs])

  const activeStep = useMemo(
    () => steps.find(s => asNumber(s.id) === selectedStepId) || steps[0] || null,
    [steps, selectedStepId]
  )

  if (!runId) {
    return (
      <Panel>
        <SectionHeading eyebrow="Trace 瀑布流" title="单次运行全链路回放" meta="从左侧选择一条 Agent 运行记录，查看并行工具调用时序与护栏裁决。" />
        <EmptyState icon={<Layers size={18} />} title="暂未选中运行记录" description="点击左侧任意一次 Agent 执行即可展开真实 Trace 瀑布流。" />
      </Panel>
    )
  }

  const confidence = asNumber(suggestion.confidence, 0)
  const redFlag = asBoolean(run.red_flag) || asBoolean(suggestion.red_flag)

  return (
    <Panel>
      <SectionHeading
        eyebrow="Trace 瀑布流"
        title={`运行 #${runId} 全链路追踪`}
        meta={`${dateText(run.create_time)} · 会话 #${asText(run.session_id, '—')} · ${asText(run.department, '待匹配科室')} / ${asText(run.doctor, '待匹配医生')}`}
        actions={<StatusPill value={redFlag ? '命中红旗护栏' : asText(run.status)} tone={redFlag ? 'danger' : run.status === 'FAILED' ? 'danger' : 'positive'} />}
      />
      <QueryState query={traceQuery} onRetry={() => void traceQuery.refetch()}>
        <div className="px-6 pb-6 space-y-5 text-xs">
          {/* 关键耗时分解条 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <span className="text-[var(--subtle)] flex items-center gap-1"><Clock3 size={12} />端到端总耗时</span>
              <strong className="block text-base mt-1 text-[var(--text)] tabular-nums">{asNumber(summary.totalMs, 0)} ms</strong>
            </div>
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <span className="text-[var(--subtle)] flex items-center gap-1"><Bot size={12} />模型推理 / 预取</span>
              <strong className="block text-base mt-1 text-[var(--text)] tabular-nums">{asNumber(summary.modelOverheadMs, 0)} ms</strong>
            </div>
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <span className="text-[var(--subtle)] flex items-center gap-1"><Wrench size={12} />工具累计耗时</span>
              <strong className="block text-base mt-1 text-[var(--action)] tabular-nums">{asNumber(summary.toolTotalMs, 0)} ms</strong>
            </div>
            <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)]">
              <span className="text-[var(--subtle)] flex items-center gap-1"><Activity size={12} />并行轮次 / 异常</span>
              <strong className="block text-base mt-1 text-[var(--text)] tabular-nums">
                {asNumber(summary.parallelTurns, 0)} 轮并行 · {asNumber(summary.failedTools, 0)} 失败
              </strong>
            </div>
          </div>

          {/* 瀑布流泳道 */}
          {turns.length ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--subtle)] px-1">
                <span>执行轮次与并行 Span（点击任意 Span 查看入参/出参详情）</span>
                <span className="tabular-nums">0 ms — {asNumber(summary.totalMs, 0)} ms</span>
              </div>
              {turns.map(turn => (
                <div key={turn.turnIndex} className="rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[var(--line)] font-semibold text-[var(--text)]">
                        第 {turn.turnIndex} 轮
                      </span>
                      {turn.turnSteps.length > 1 && (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--action-soft)] text-[var(--action)] font-medium">
                          并行 ×{turn.turnSteps.length}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--subtle)] tabular-nums">本轮耗时 {turn.turnMaxMs} ms</span>
                  </div>

                  <div className="space-y-1.5">
                    {turn.turnSteps.map(step => {
                      const sid = asNumber(step.id)
                      const costMs = asNumber(step.cost_ms, 0)
                      const widthPct = Math.max(6, Math.min(100 - turn.startPct, Math.round((costMs / turn.totalMs) * 100)))
                      const log = logByStepId.get(sid)
                      const failed = log?.status === 'FAILED'
                      const isSelected = activeStep && asNumber(activeStep.id) === sid
                      return (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => setSelectedStepId(sid)}
                          className={`w-full text-left rounded-lg p-2 border transition-all flex flex-col sm:flex-row sm:items-center gap-2 ${
                            isSelected
                              ? 'bg-white border-[var(--action)] shadow-xs'
                              : 'bg-white/75 border-transparent hover:border-[var(--line-strong)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 sm:w-44 shrink-0">
                            {failed ? <AlertTriangle size={13} className="text-[var(--danger)] shrink-0" /> : <CheckCircle2 size={13} className="text-[var(--success)] shrink-0" />}
                            <strong className="truncate text-[var(--text)]">{asText(step.tool_code, 'llm_step')}</strong>
                          </div>
                          <div className="flex-1 h-3 rounded-full bg-[var(--surface-muted)] relative overflow-hidden">
                            <div
                              className={`h-full rounded-full ${failed ? 'bg-[var(--danger)]' : 'bg-[var(--action)]'}`}
                              style={{ marginLeft: `${turn.startPct}%`, width: `${widthPct}%` }}
                            />
                          </div>
                          <span className="sm:w-16 text-right font-medium tabular-nums text-[var(--muted)] shrink-0">
                            {costMs} ms
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={redFlag ? <ShieldAlert size={18} /> : <Bot size={18} />}
              title={redFlag ? '红旗规则前置硬拦截（零工具耗时）' : '无工具调用步骤'}
              description={redFlag ? '系统在 Stage 1 红旗规则阶段直接阻断并转急诊处理，未消耗工具调用轮次。' : '本次运行未产生工具调用记录。'}
            />
          )}

          {/* 选中 Span 载荷检视 */}
          {activeStep && (
            <div className="rounded-xl border border-[var(--line)] bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <strong className="text-[var(--text)]">
                  Span 详情 · {asText(activeStep.tool_code)}（第 {asText(activeStep.step_index)} 轮 · {asNumber(activeStep.cost_ms, 0)} ms）
                </strong>
                <span className="text-[11px] text-[var(--subtle)]">{dateText(activeStep.create_time)}</span>
              </div>
              {Boolean(activeStep.thought) && (
                <div className="p-2.5 rounded-lg bg-[var(--surface-sunk)] border border-[var(--line)] text-[var(--muted)] leading-relaxed">
                  <strong className="text-[var(--text)]">模型思考：</strong>{asText(activeStep.thought)}
                </div>
              )}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                <div>
                  <span className="block text-[11px] font-medium text-[var(--subtle)] mb-1">工具入参（input_json）</span>
                  <pre className="p-2.5 rounded-lg bg-[#0f172a] text-[#e2e8f0] text-[11px] overflow-x-auto max-h-44">{formatJson(activeStep.input_json)}</pre>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-[var(--subtle)] mb-1">返回结果（output_json）</span>
                  <pre className="p-2.5 rounded-lg bg-[#0f172a] text-[#e2e8f0] text-[11px] overflow-x-auto max-h-44">{formatJson(activeStep.output_json)}</pre>
                </div>
              </div>
            </div>
          )}

          {/* 最终分诊裁决与转化结果 */}
          {Boolean(suggestion.suggestion_id) && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-sunk)] p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[var(--text)]">分诊裁决与护栏结果</strong>
                <div className="flex items-center gap-2">
                  <StatusPill value={`置信度 ${Math.round(confidence * 100)}%`} tone={confidence >= 0.7 ? 'positive' : 'warning'} />
                  <StatusPill value={asNumber(suggestion.registered, 0) === 1 ? '已转化为挂号' : asText(suggestion.status, 'PENDING')} tone={asNumber(suggestion.registered, 0) === 1 ? 'positive' : 'neutral'} />
                </div>
              </div>
              <p className="text-[var(--muted)] leading-relaxed">{asText(suggestion.reason, '无裁决说明')}</p>
              {Boolean(suggestion.red_flag_advice) && (
                <p className="text-[var(--danger)] font-medium">安全护栏提示：{asText(suggestion.red_flag_advice)}</p>
              )}
            </div>
          )}
        </div>
      </QueryState>
    </Panel>
  )
}
