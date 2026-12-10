import type { ViewScope, EvidenceView } from '../../app/evidence'
import { RoleScopeGate } from '../../components/evidence/RoleScopeGate'
import { FailureBanner } from '../../components/evidence/FailureBanner'
import { ConfidenceMeter } from '../../components/evidence/ConfidenceMeter'
import { EvidenceStepRow } from '../../components/evidence/EvidenceStepRow'
import { FactLedger } from '../../components/evidence/FactLedger'
import { useEvidenceStore } from '../../app/evidence'

/**
 * v3 证据台桥接：直接消费 useAgentEvidence 产出的 EvidenceView。
 * 不经过 AgentEvidencePanel 的 run→store 路径，避免二次归一化与假数据。
 */
export function EvidenceBridge({
  view, scope, demo = false
}: {
  view?: EvidenceView
  scope: ViewScope
  demo?: boolean
}) {
  const correctFact = useEvidenceStore(s => s.correctFact)

  if (!view) return null

  return (
    <RoleScopeGate scope={scope}>
      <div className="flex flex-col gap-3">
        {demo && (
          <div role="status" className="text-[11px] text-warning bg-warning-soft border border-warning/30 rounded-sm px-3 py-2">
            演示数据：当前展示的是内置样例，不代表真实 Agent 运行结果
          </div>
        )}
        <FailureBanner state={view.failure} />
        <ConfidenceMeter value={view.confidence} />
        <ol className="list-none m-0 p-0 divide-y divide-line">
          {view.steps.map(step => <EvidenceStepRow step={step} key={step.id} />)}
        </ol>
        {view.facts.length > 0 && (
          <FactLedger
            facts={view.facts}
            onChange={(factId, accepted) => correctFact(view.runId, factId, accepted)}
          />
        )}
      </div>
    </RoleScopeGate>
  )
}
