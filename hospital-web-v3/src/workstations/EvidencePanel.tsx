import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, BookOpen, CheckCircle2, ChevronDown, ChevronRight, Clock, Cpu, ShieldAlert, Sparkles, XCircle } from 'lucide-react'
import type { EvidenceStep, EvidenceView, ViewScope } from '../app/evidence/types'
import { canSee } from '../app/evidence/roleScope'
import { AiBadge, Badge, Panel, PanelHeader } from '../components/ui/primitives'
import { cn } from '../lib/cn'
import { msLabel, prettyJson, text } from '../console/format'

export function LiveTracePill({ steps, active }: { steps: Array<{ phase: string; label: string }>; active: boolean }) {
  const [expanded, setExpanded] = useState(true)
  if (!active && steps.length === 0) return null
  const latest = steps[steps.length - 1]
  const canToggle = steps.length > 1
  return (
    <div className="cx-fade-up overflow-hidden rounded-md border border-agent-line bg-agent-wash/60 text-[11px]">
      <button
        type="button"
        onClick={() => canToggle && setExpanded(prev => !prev)}
        aria-expanded={canToggle ? expanded : undefined}
        className={cn(
          'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-agent transition-colors',
          canToggle ? 'cursor-pointer hover:bg-agent-wash' : 'cursor-default'
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {active ? (
            <span className="cx-pulse-dot h-2 w-2 shrink-0 rounded-full bg-agent text-agent" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-verified" aria-hidden="true" />
          )}
          <span className="truncate font-medium">
            {latest?.label ?? 'Agent 正在并行核验…'}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-ink-tertiary tabular-nums">
          <span>{active ? `步骤 ${steps.length || 1}` : `已完成 ${steps.length} 步`}</span>
          {canToggle ? (
            expanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )
          ) : null}
        </span>
      </button>
      {canToggle && expanded ? (
        <ol className="space-y-1.5 border-t border-agent-line/60 bg-surface/50 px-3 py-2.5">
          {steps.map((s, idx) => {
            const isCurrent = active && idx === steps.length - 1
            return (
              <li key={`${s.phase}-${idx}`} className="flex items-center gap-2 text-[11px]">
                {isCurrent ? (
                  <span className="cx-pulse-dot h-1.5 w-1.5 shrink-0 rounded-full bg-agent text-agent" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-verified" aria-hidden="true" />
                )}
                <span className={cn(isCurrent ? 'font-medium text-ink' : 'text-ink-secondary')}>
                  {s.label}
                </span>
              </li>
            )
          })}
        </ol>
      ) : null}
    </div>
  )
}

export function ConfidenceMatrix({ view }: { view: EvidenceView }) {
  const dims = [
    { key: 'redFlag', label: '红旗安全边界', ok: view.confidence.redFlag },
    { key: 'tool', label: '确定性工具核验', ok: view.confidence.tool },
    { key: 'knowledge', label: '循证指南召回', ok: view.confidence.knowledge },
    { key: 'slot', label: '实时号源锁定', ok: view.confidence.slot }
  ]
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {dims.map(d => (
        <div
          key={d.key}
          className={cn(
            'flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px]',
            d.ok ? 'border-verified-line bg-verified-wash text-verified' : 'border-line bg-raised text-ink-tertiary'
          )}
        >
          {d.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <XCircle className="h-3.5 w-3.5 shrink-0 opacity-60" />}
          <span className="font-medium">{d.label}</span>
        </div>
      ))}
    </div>
  )
}

function StepRow({ step, scope }: { step: EvidenceStep; scope: ViewScope }) {
  const [open, setOpen] = useState(false)
  const canInspect = canSee(scope, 'citation') && Boolean(step.detail || step.citation)

  return (
    <div className="rounded border border-line bg-surface">
      <button
        type="button"
        disabled={!canInspect}
        onClick={() => canInspect && setOpen(v => !v)}
        className={cn(
          'flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors',
          canInspect ? 'hover:bg-hover cursor-pointer' : 'cursor-default'
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-raised text-[11px] font-semibold text-ink-secondary tabular-nums">
            {step.index}
          </span>
          <Cpu className="h-3.5 w-3.5 shrink-0 text-agent" />
          <span className="font-medium text-ink">{step.title}</span>
          <span className="truncate text-[11px] text-ink-tertiary">{step.summary}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge tone={step.status === 'FAILED' ? 'critical' : 'verified'}>{step.status === 'FAILED' ? '异常' : '已核验'}</Badge>
          <span className="text-[11px] text-ink-faint tabular-nums">{msLabel(step.costMs)}</span>
          {canInspect ? open ? <ChevronDown className="h-3.5 w-3.5 text-ink-tertiary" /> : <ChevronRight className="h-3.5 w-3.5 text-ink-tertiary" /> : null}
        </div>
      </button>

      {open && canInspect ? (
        <div className="border-t border-line bg-inset px-3 py-2.5 text-[11px] space-y-2">
          {step.detail ? (
            <pre className="max-h-48 overflow-auto rounded border border-line bg-surface p-2 font-mono text-[11px] text-ink-secondary whitespace-pre-wrap break-all">
              {prettyJson(step.detail)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function renderTextWithCitations(
  content: string,
  totalCitations: number,
  activeIndex: number | null,
  onSelect: (index: number) => void
) {
  if (totalCitations <= 0 || !/\[\d+\]/.test(content)) return content
  const parts = content.split(/(\[\d+\])/g)
  return parts.map((part, i) => {
    const match = /^\[(\d+)\]$/.exec(part)
    if (!match) return part
    const num = Number(match[1])
    const idx = num - 1
    if (idx < 0 || idx >= totalCitations) return part
    const isActive = activeIndex === idx
    return (
      <button
        key={`${part}-${i}`}
        type="button"
        onClick={() => onSelect(idx)}
        aria-pressed={isActive}
        aria-label={`定位至循证依据 [${num}]`}
        className={cn(
          'mx-0.5 inline-flex items-center rounded px-1 py-0 text-[10px] font-semibold leading-4 align-baseline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal',
          isActive
            ? 'bg-signal text-on-signal'
            : 'border border-signal-line bg-signal-wash text-signal hover:bg-signal/15'
        )}
      >
        [{num}]
      </button>
    )
  })
}

export function EvidencePanel({
  view,
  scope,
  citations,
  title = 'AI 临床推理与循证溯源',
  activeCitation,
  onSelectCitation
}: {
  view: EvidenceView | null | undefined
  scope: ViewScope
  citations?: Array<{ title: string; organization?: string; sectionRef?: string; score?: number; excerpt?: string }>
  title?: string
  activeCitation?: number | null
  onSelectCitation?: (index: number) => void
}) {
  const [internalActive, setInternalActive] = useState<number | null>(null)
  const cardRefs = useRef<Array<HTMLDivElement | null>>([])
  const selectedIdx = activeCitation !== undefined ? activeCitation : internalActive
  const totalCitations = citations?.length ?? 0

  useEffect(() => {
    if (selectedIdx === null || selectedIdx < 0 || selectedIdx >= totalCitations) return
    const el = cardRefs.current[selectedIdx]
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [selectedIdx, totalCitations])

  const handleSelectCitation = (idx: number) => {
    if (onSelectCitation) {
      onSelectCitation(idx)
    } else {
      setInternalActive(prev => (prev === idx ? null : idx))
    }
  }

  if (!view) {
    return (
      <Panel>
        <PanelHeader title={title} action={<AiBadge label="等待轨迹" />} />
        <div className="p-4 text-xs text-ink-tertiary">当前尚未关联 Agent 推理运行轨迹。</div>
      </Panel>
    )
  }

  return (
    <Panel>
      <PanelHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>{title}</span>
            <AiBadge label={`Run #${view.runId}`} />
            {view.redFlag ? (
              <Badge tone="critical">
                <ShieldAlert className="h-3 w-3" />
                触发急诊红旗
              </Badge>
            ) : null}
          </span>
        }
        subtitle={view.updatedAt ? `最近核验时间：${text(view.updatedAt)}` : undefined}
        action={
          view.failure.kind !== 'OK' ? (
            <Badge tone="caution">
              <AlertTriangle className="h-3 w-3" />
              {view.failure.kind === 'TIMEOUT'
                ? '部分工具超时'
                : view.failure.kind === 'DEGRADED'
                  ? '降级兜底'
                  : view.failure.kind === 'STALE'
                    ? '轨迹陈旧'
                    : '待人工确认'}
            </Badge>
          ) : (
            <Badge tone="verified">循证链完整</Badge>
          )
        }
      />

      <div className="space-y-3 p-4">
        <div className="rounded-md border border-agent-line bg-agent-wash/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-ink">推荐科室：{view.departmentName || '待进一步确认'}</div>
            {view.canRegister ? <Badge tone="verified">号源可预约</Badge> : null}
          </div>
          {view.nextAction ? (
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              {canSee(scope, 'citation') && totalCitations > 0
                ? renderTextWithCitations(view.nextAction, totalCitations, selectedIdx, handleSelectCitation)
                : view.nextAction}
            </p>
          ) : null}
        </div>

        <ConfidenceMatrix view={view} />

        {view.steps.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-tertiary">
              <Clock className="h-3 w-3" />
              工具执行与确定性核验步骤（{view.steps.length}）
            </div>
            {view.steps.map(step => (
              <StepRow key={step.id} step={step} scope={scope} />
            ))}
          </div>
        ) : null}

        {citations && citations.length > 0 && canSee(scope, 'citation') ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-tertiary">
                <BookOpen className="h-3 w-3 text-signal" />
                院内循证指南命中出处（Inline Grounding）
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {citations.map((c, idx) => {
                  const isActive = selectedIdx === idx
                  return (
                    <button
                      key={`chip-${c.title}-${idx}`}
                      type="button"
                      onClick={() => handleSelectCitation(idx)}
                      aria-pressed={isActive}
                      aria-label={`定位至引用 [${idx + 1}]：${c.title}`}
                      className={cn(
                        'inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal',
                        isActive
                          ? 'border-signal bg-signal text-on-signal'
                          : 'border-signal-line bg-signal-wash/60 text-signal hover:bg-signal/15'
                      )}
                    >
                      [{idx + 1}]
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="grid gap-2">
              {citations.map((c, idx) => {
                const isActive = selectedIdx === idx
                return (
                  <div
                    key={`${c.title}-${idx}`}
                    ref={el => {
                      cardRefs.current[idx] = el
                    }}
                    data-citation-index={idx + 1}
                    className={cn(
                      'rounded border p-2.5 transition-all',
                      isActive
                        ? 'border-signal bg-signal-wash ring-2 ring-signal/40'
                        : 'border-signal-line bg-signal-wash/40 hover:border-signal/60'
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <span
                          className={cn(
                            'inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-bold',
                            isActive ? 'bg-signal text-on-signal' : 'bg-signal/15 text-signal'
                          )}
                        >
                          {idx + 1}
                        </span>
                        <span>{c.title}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        {c.organization ? <Badge tone="signal">{c.organization}</Badge> : null}
                        {c.sectionRef ? <Badge tone="neutral">{c.sectionRef}</Badge> : null}
                      </div>
                    </div>
                    {c.excerpt ? <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{c.excerpt}</p> : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}
