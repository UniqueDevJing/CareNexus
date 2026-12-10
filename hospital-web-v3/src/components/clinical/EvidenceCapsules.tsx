import { useEffect, useState } from 'react'
import { CheckCircle2, FileSearch, MinusCircle, Sparkles } from 'lucide-react'
import { asText, type Row } from '../../lib/types'
import { cn } from '../../lib/cn'

const factLabelMap: Record<string, string> = {
  symptom: '核心症状',
  duration: '持续时长',
  onset_time: '起病时间',
  negated_symptom: '已排除症状',
  red_flag_screen: '安全筛查',
  allergy: '过敏史',
  past_history: '既往史',
  severity: '严重程度'
}

export function EvidenceCapsules({
  facts,
  onQuote
}: {
  facts: Row[]
  onQuote?: (snippet: string) => void
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  useEffect(() => {
    setActiveIndex(null)
  }, [facts])

  if (!facts.length) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-surface-sunk p-3 text-xs text-subtle">
        暂无结构化预问诊证据胶囊
      </div>
    )
  }

  const activeFact = activeIndex !== null ? facts[activeIndex] : null

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {facts.map((fact, idx) => {
          const isNeg = asText(fact.polarity) === 'NEGATIVE'
          const keyLabel = factLabelMap[asText(fact.fact_key)] || asText(fact.fact_key)
          const value = asText(fact.fact_value)
          const selected = activeIndex === idx
          return (
            <button
              key={String(fact.id || idx)}
              type="button"
              onClick={() => setActiveIndex(selected ? null : idx)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                isNeg
                  ? 'border-success bg-success-soft text-success hover:bg-success-soft'
                  : 'border-line-strong bg-white text-text hover:border-action hover:bg-action-soft',
                selected && 'ring-2 ring-[#0B5D66]/30 border-action'
              )}
              title="点击查看证据溯源"
            >
              {isNeg ? <MinusCircle size={12} /> : <CheckCircle2 size={12} className="text-action" />}
              <span className="text-subtle">{keyLabel}:</span>
              <span>{value}</span>
            </button>
          )
        })}
      </div>

      {activeFact && (
        <div className="rounded-xl border border-action bg-action-soft/70 p-3 text-xs text-text flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-semibold text-action">
              <FileSearch size={13} />
              证据溯源 · {asText(activeFact.source_type, '预问诊提取')}
            </span>
            {onQuote && (
              <button
                type="button"
                onClick={() => {
                  const label = factLabelMap[asText(activeFact.fact_key)] || asText(activeFact.fact_key)
                  onQuote(`${label}：${asText(activeFact.fact_value)}`)
                }}
                className="inline-flex items-center gap-1 rounded-md bg-action px-2 py-0.5 text-[11px] font-medium text-white hover:bg-action-dark"
              >
                <Sparkles size={11} />引用到病历
              </button>
            )}
          </div>
          <p className="text-muted leading-relaxed">
            {asText(activeFact.source_text || activeFact.fact_value, '来自患者结构化预问诊记录')}
          </p>
        </div>
      )}
    </div>
  )
}
