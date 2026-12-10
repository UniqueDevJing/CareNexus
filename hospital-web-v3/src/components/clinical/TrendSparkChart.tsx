import { useState } from 'react'
import { asNumber, asText, type Row } from '../../lib/types'

export function TrendSparkChart({
  runs,
  title = 'Agent 执行耗时趋势 (ms)'
}: {
  runs: Row[]
  title?: string
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  const points = runs
    .slice(0, 14)
    .reverse()
    .map((r, idx) => ({
      label: `#${asText(r.run_id || r.id, String(idx + 1))}`,
      value: Math.max(0, asNumber(r.cost_ms)),
      failed: asText(r.status) === 'FAILED',
      dept: asText(r.department, '待匹配')
    }))

  if (!points.length) return null

  const width = 640
  const height = 148
  const padX = 16
  const padY = 18
  const maxVal = Math.max(...points.map(p => p.value), 100)
  const avgMs = Math.round(points.reduce((acc, p) => acc + p.value, 0) / points.length)
  const failCount = points.filter(p => p.failed).length

  const coords = points.map((p, i) => {
    const x = points.length === 1
      ? width / 2
      : padX + (i / (points.length - 1)) * (width - padX * 2)
    const y = height - padY - (p.value / maxVal) * (height - padY * 2)
    return { ...p, x, y, i }
  })

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`
  const active = hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1]

  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-[var(--line)]">
        <div>
          <span className="text-[11px] font-medium text-[var(--subtle)] uppercase tracking-wider">Telemetry · 实时延迟观测</span>
          <h3 className="text-sm font-semibold text-[var(--text)] mt-0.5">{title}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-[var(--surface-sunk)] border border-[var(--line)] text-[var(--muted)] tabular-nums">
            均值 <strong className="text-[var(--text)]">{avgMs} ms</strong> · 峰值 <strong className="text-[var(--text)]">{maxVal} ms</strong>
          </span>
          <span className={`px-2.5 py-1 rounded-lg border font-medium tabular-nums ${
            failCount > 0
              ? 'bg-[var(--danger-soft)] border-[var(--danger)]/20 text-[var(--danger)]'
              : 'bg-[var(--action-soft)] border-[var(--action)]/20 text-[var(--action)]'
          }`}>
            {active.label} · {active.dept} · {active.value} ms{active.failed ? ' (失败)' : ''}
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-32 overflow-visible" role="img" aria-label={title}>
        <defs>
          <linearGradient id="carenexusSparkFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--action)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--action)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map(ratio => {
          const gy = height - padY - ratio * (height - padY * 2)
          return (
            <line
              key={ratio}
              x1={padX}
              y1={gy}
              x2={width - padX}
              y2={gy}
              stroke="var(--line)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          )
        })}
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="var(--line-strong)" strokeWidth="1" />
        <path d={areaPath} fill="url(#carenexusSparkFill)" />
        <path d={linePath} fill="none" stroke="var(--action)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {coords.map(c => {
          const isHot = active.i === c.i
          return (
            <g
              key={c.label}
              onMouseEnter={() => setHoveredIdx(c.i)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              {isHot && (
                <line x1={c.x} y1={padY} x2={c.x} y2={height - padY} stroke="var(--action)" strokeOpacity="0.25" strokeDasharray="2 2" />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={isHot ? 5.5 : c.failed ? 4.5 : 3.2}
                fill={c.failed ? 'var(--danger)' : 'var(--action)'}
                stroke="var(--surface)"
                strokeWidth="1.8"
              />
              <title>{`${c.label}: ${c.value} ms${c.failed ? ' (失败)' : ''}`}</title>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
