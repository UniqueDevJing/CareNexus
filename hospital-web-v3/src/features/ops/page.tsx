import { useState } from 'react'
import { PageHeader } from '../../components/Primitives'
import { AsyncState } from '../../ui'
import { EvidenceBridge } from '../shared/EvidenceBridge'
import { useAgentEvidence, useDemoEvidence } from '../../domain/evidence'
import { useAgentRuns, extractRuns, extractToolLogs, runIdOf } from './hooks/useAgentRuns'
import { RunTimeline } from './components/RunTimeline'
import { TraceTimeline } from './components/TraceTimeline'
import { useDemoMode } from '../../domain/evidence'

export function OperationsV3() {
  const runsQuery = useAgentRuns()
  const runs = extractRuns(runsQuery.data)
  const toolLogs = extractToolLogs(runsQuery.data)
  const [selected, setSelected] = useState<string | null>(null)
  const activeId = selected ?? (runs[0] ? runIdOf(runs[0]) : null)
  const demo = useDemoMode()

  const real = useAgentEvidence(activeId, 'ops_admin')
  const fallback = useDemoEvidence('ops_admin')
  const evidence = demo ? fallback : real

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="智能体可观测性 · v3"
        title="Agent 执行"
        description="时间线、证据台、工具瀑布流共用同一份服务端数据；无字段时显示空态，不拼装 DTO。"
        actions={demo ? <span className="v3-pill v3-pill--warning"><i aria-hidden />演示模式</span> : undefined}
      />
      <AsyncState
        pending={runsQuery.isPending}
        error={runsQuery.error}
        onRetry={() => void runsQuery.refetch()}
      >
        <div className="grid grid-cols-1 2xl:grid-cols-12 gap-4 items-start">
          <div className="2xl:col-span-4 min-w-0">
            <RunTimeline runs={runs} toolLogs={toolLogs} activeId={activeId} onSelect={setSelected} />
          </div>
          <div className="2xl:col-span-8 min-w-0 flex flex-col gap-4">
            <section className="v3-panel" aria-label="Agent 证据台">
              <div className="v3-panel__head">
                <h2 className="text-sm font-semibold m-0">Agent 证据台</h2>
                <p className="text-xs text-muted mt-1 mb-0">
                  运行 #{activeId ?? '—'} · {demo ? '内置样例' : '服务端真实字段'}
                </p>
              </div>
              <div className="v3-panel__body">
                <AsyncState
                  pending={evidence.isPending}
                  error={evidence.error}
                  empty={!activeId && !demo}
                  emptyTitle="暂无选中的运行记录"
                  emptyDescription="从左侧选择一次运行，或加 ?demo=1 查看内置样例。"
                  onRetry={() => void evidence.refetch()}
                >
                  <EvidenceBridge view={evidence.data} scope="OPS" demo={demo} />
                </AsyncState>
              </div>
            </section>
            <TraceTimeline runId={activeId} toolLogs={toolLogs} />
          </div>
        </div>
      </AsyncState>
    </div>
  )
}
