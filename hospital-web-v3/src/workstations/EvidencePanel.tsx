import { useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  ShieldAlert,
  Sparkles,
  XCircle
} from 'lucide-react'
import type { EvidenceStep, EvidenceView, ViewScope } from '../app/evidence/types'
import { canSee } from '../app/evidence/roleScope'
import { AiBadge, Badge, Panel, PanelHeader } from '../components/ui/primitives'
import { cn } from '../lib/cn'
import { msLabel, prettyJson, text } from '../console/format'

export function LiveTracePill({
  steps,
  active
}: {
  steps: Array<{ phase: string; label: string }>
  active: boolean
}) {
  if (!active && steps.length === 0) return null
  const latest = steps[steps.length - 1]
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-agent-line bg-agent-wash/70 px-3 py-1.5 text-[11px] text-agent">
      <Sparkles className={cn('h-3.5 w-3.5 shrink-0', active && 'animate-pulse')} />
      <span className="font-medium">{latest?.label ?? 'Agent 正在并行核验…'}</span>
      {steps.length > 1 ? (
        <span className="text-ink-tertiary">（已完成 {steps.length} 个核验步骤）</span>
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
            d.ok
              ? 'border-verified-line bg-verified-wash text-verified'
              : 'border-line bg-raised text-ink-tertiary'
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
          'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs',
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
          <Badge tone={step.status === 'FAILED' ? 'critical' : 'verified'}>
            {step.status === 'FAILED' ? '异常' : '已核验'}
          </Badge>
          <span className="text-[11px] text-ink-faint tabular-nums">{msLabel(step.costMs)}</span>
          {canInspect ? (
            open ? <ChevronDown className="h-3.5 w-3.5 text-ink-tertiary" /> : <ChevronRight className="h-3.5 w-3.5 text-ink-tertiary" />
          ) : null}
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

export function EvidencePanel({
  view,
  scope,
  citations,
  title = 'AI 临床推理与循证溯源'
}: {
  view: EvidenceView | null | undefined
  scope: ViewScope
  citations?: Array<{ title: string; organization?: string; sectionRef?: string; score?: number; excerpt?: string }>
  title?: string
}) {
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
          <span className="flex items-center gap-2">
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
            <div className="text-xs font-semibold text-ink">
              推荐科室：{view.departmentName || '待进一步确认'}
            </div>
            {view.canRegister ? <Badge tone="verified">号源可预约</Badge> : null}
          </div>
          {view.nextAction ? (
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{view.nextAction}</p>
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
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-tertiary">
              <BookOpen className="h-3 w-3 text-signal" />
              院内循证指南命中出处（Inline Grounding）
            </div>
            <div className="grid gap-2">
              {citations.map((c, idx) => (
                <div key={`${c.title}-${idx}`} className="rounded border border-signal-line bg-signal-wash/40 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">{c.title}</span>
                    <div className="flex items-center gap-1.5">
                      {c.organization ? <Badge tone="signal">{c.organization}</Badge> : null}
                      {c.sectionRef ? <Badge tone="neutral">{c.sectionRef}</Badge> : null}
                    </div>
                  </div>
                  {c.excerpt ? (
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{c.excerpt}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}
