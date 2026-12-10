import type { ConfidenceBreakdown } from '../../app/evidence/types'

const ITEMS: Array<{ key: keyof ConfidenceBreakdown; label: string }> = [
  { key: 'redFlag', label: '红旗排除' },
  { key: 'tool', label: '工具核验' },
  { key: 'knowledge', label: '知识证据' },
  { key: 'slot', label: '可约号源' }
]

export function ConfidenceMeter({ value }: { value: ConfidenceBreakdown }) {
  return (
    <div className="confidence-meter" aria-label="置信度分解">
      {ITEMS.map(({ key, label }) => (
        <div className="confidence-row" key={key}>
          <span className="confidence-label">{label}</span>
          <span className={`confidence-track ${value[key] ? 'is-ok' : 'is-warn'}`}>
            <i style={{ width: value[key] ? '100%' : '22%' }} />
          </span>
          <span className="confidence-text">{value[key] ? '通过' : '未通过'}</span>
        </div>
      ))}
    </div>
  )
}
