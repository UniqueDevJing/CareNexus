import type { EvidenceFact } from '../../app/evidence/types'

export function FactLedger({
  facts,
  onChange
}: {
  facts: EvidenceFact[]
  onChange: (factId: number, accepted: boolean) => void
}) {
  return (
    <fieldset className="fact-ledger">
      <legend>结构化事实账本</legend>
      {facts.map(fact => (
        <label className={`fact-row fact-row--${fact.state.toLowerCase()}`} key={fact.id}>
          <input
            type="checkbox"
            checked={fact.state === 'CONFIRMED'}
            disabled={fact.state === 'REJECTED'}
            onChange={event => onChange(fact.id, event.target.checked)}
          />
          <span>
            <strong className={fact.state === 'REJECTED' ? 'is-rejected' : undefined}>{fact.label}</strong>
            <small>{fact.detail}</small>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
