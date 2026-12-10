import { useState } from 'react'
import type { EvidenceStep } from '../../app/evidence/types'
import { useScope } from './RoleScopeGate'

export function EvidenceStepRow({ step }: { step: EvidenceStep }) {
  const [open, setOpen] = useState(false)
  const { see } = useScope()
  const hasDetail = Boolean(step.detail) && see('toolDetail')

  return (
    <li className={`evidence-step evidence-step--${step.status.toLowerCase()}`}>
      <span className="step-dot" aria-hidden="true" />
      <div className="step-body">
        <div className="step-head">
          <strong>{step.index}. {step.title}</strong>
          <time>{step.costMs} ms</time>
        </div>
        <p>{step.summary}</p>
        {hasDetail && (
          <div className="tool-detail">
            <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
              {open ? '收起原始结果' : '展开原始结果'}
            </button>
            {open && <pre>{step.detail}</pre>}
          </div>
        )}
        {step.citation && (
          <div className="step-citation">
            <strong>{step.citation.title}</strong>
            <span>{step.citation.organization} · 相关度 {step.citation.score.toFixed(2)}</span>
          </div>
        )}
      </div>
    </li>
  )
}
