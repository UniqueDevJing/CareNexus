import { useEffect } from 'react'
import { useEvidenceStore } from '../../app/evidence/store'
import type { AgentRunDTO, EvidenceFact, ViewScope } from '../../app/evidence/types'
import { RoleScopeGate } from './RoleScopeGate'
import { FailureBanner } from './FailureBanner'
import { EvidenceStepRow } from './EvidenceStepRow'
import { ConfidenceMeter } from './ConfidenceMeter'
import { FactLedger } from './FactLedger'

/** 数据由调用方加载后传入；支持外部注入真实 facts 账本与修正回调 */
export function AgentEvidencePanel({
  run,
  scope,
  facts,
  onFactChange,
  loading = false,
  error = false,
  onRetry
}: {
  run?: AgentRunDTO
  scope: ViewScope
  facts?: EvidenceFact[]
  onFactChange?: (factId: number, accepted: boolean) => void
  loading?: boolean
  error?: boolean
  onRetry?: () => void
}) {
  const view = useEvidenceStore(state => run ? state.views[run.runId] : undefined)
  const loadRun = useEvidenceStore(state => state.loadRun)
  const setScope = useEvidenceStore(state => state.setScope)
  const setFacts = useEvidenceStore(state => state.setFacts)
  const correctFact = useEvidenceStore(state => state.correctFact)

  useEffect(() => { setScope(scope) }, [scope, setScope])
  useEffect(() => {
    if (!run) return
    loadRun(run)
    if (facts) {
      setFacts(run.runId, facts)
    }
  }, [run, facts, loadRun, setFacts])

  if (loading) return <div className="h-32 rounded-lg bg-[var(--surface-sunk)] border border-[var(--line)] animate-pulse" aria-busy="true" />
  if (error || !run || !view) {
    return (
      <div role="alert" className="p-4 rounded-lg border border-[var(--danger)]/30 bg-[#FEF2F2] text-xs text-[var(--danger)] flex items-center justify-between gap-3">
        <p className="m-0">证据链暂时无法加载</p>
        {onRetry && <button type="button" className="button button--quiet" onClick={onRetry}>重试</button>}
      </div>
    )
  }

  return (
    <RoleScopeGate scope={scope}>
      <section className="bg-white border border-[var(--line)] rounded-xl divide-y divide-[var(--line)] overflow-hidden" aria-label="Agent 证据台">
        <div className="p-4 space-y-3">
          <FailureBanner state={view.failure} onRetry={onRetry} />
          <ConfidenceMeter value={view.confidence} />
        </div>
        <ol className="divide-y divide-[var(--line)] m-0 p-0 list-none">
          {view.steps.map(step => <EvidenceStepRow step={step} key={step.id} />)}
        </ol>
        {view.facts.length > 0 && (
          <div className="p-4 bg-[var(--surface-sunk)]">
            <FactLedger
              facts={view.facts}
              onChange={(factId, accepted) => {
                correctFact(run.runId, factId, accepted)
                onFactChange?.(factId, accepted)
              }}
            />
          </div>
        )}
      </section>
    </RoleScopeGate>
  )
}
