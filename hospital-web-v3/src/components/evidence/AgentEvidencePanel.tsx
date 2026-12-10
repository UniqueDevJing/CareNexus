import { useEffect } from 'react'
import { useEvidenceStore } from '../../app/evidence/store'
import type { AgentRunDTO, ViewScope } from '../../app/evidence/types'
import { RoleScopeGate } from './RoleScopeGate'
import { FailureBanner } from './FailureBanner'
import { EvidenceStepRow } from './EvidenceStepRow'
import { ConfidenceMeter } from './ConfidenceMeter'
import { FactLedger } from './FactLedger'

/** 数据由调用方加载后传入；MVP 用 mockRun，FULL 档接 TanStack Query */
export function AgentEvidencePanel({
  run,
  scope,
  loading = false,
  error = false,
  onRetry
}: {
  run?: AgentRunDTO
  scope: ViewScope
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
    if (view?.facts.length === 0) {
      // 事实账本由调用方注入；此处不硬编码业务数据
      setFacts(run.runId, [])
    }
  }, [run, loadRun, setFacts, view?.facts.length])

  if (loading) return <div className="evidence-skeleton" aria-busy="true" />
  if (error || !run || !view) {
    return (
      <div role="alert" className="error-state">
        <p>证据链暂时无法加载</p>
        {onRetry && <button type="button" onClick={onRetry}>重试</button>}
      </div>
    )
  }

  return (
    <RoleScopeGate scope={scope}>
      <section className="agent-evidence" aria-label="Agent 证据台">
        <FailureBanner state={view.failure} onRetry={onRetry} />
        <ConfidenceMeter value={view.confidence} />
        <ol className="evidence-steps">
          {view.steps.map(step => <EvidenceStepRow step={step} key={step.id} />)}
        </ol>
        {view.facts.length > 0 && (
          <FactLedger
            facts={view.facts}
            onChange={(factId, accepted) => correctFact(run.runId, factId, accepted)}
          />
        )}
      </section>
    </RoleScopeGate>
  )
}
