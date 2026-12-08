import { asNumber, asText, type Row } from '../../lib/types'

export function TrendSparkChart({
  runs,
  title = 'Agent 执行耗时趋势 (ms)'
}: {
  runs: Row[]
  title?: string
}) {
  const points = runs
    .slice(0, 12)
    .reverse()
    .map((r, idx) => ({
      label: `#${asText(r.run_id || r.id, String(idx + 1))}`,
      value: Math.max(0, asNumber(r.cost_ms)),
      failed: asText(r.status) === 'FAILED'
    }))

  if (!points.length) return null

  const width = 560
  const height = 120
  const padX = 14
  const padY = 16
  const maxVal = Math.max(...points.map(p => p.value), 100)

  const coords = points.map((p, i) => {
    const x = points.length === 1
      ? width / 2
      : padX + (i / (points.length - 1)) * (width - padX * 2)
    const y = height - padY - (p.value / maxVal) * (height - padY * 2)
    return { ...p, x, y }
  })

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`

  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between mb-3">
        <div>
          <span className="text-[11px] font-medium text-[#64748B]">实时性能观测</span>
          <h3 className="text-sm font-semibold text-[#0F172A]">{title}</h3>
        </div>
        <span className="text-xs text-[#0B5D66] bg-[#F0FDFA] border border-[#99F6E4] px-2.5 py-0.5 rounded-full font-medium tabular-nums">
          近 {points.length} 次运行
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-28 overflow-visible" role="img" aria-label={title}>
        <defs>
          <linearGradient id="carenexusSparkFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0B5D66" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0B5D66" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#E2E8F0" strokeWidth="1" />
        <path d={areaPath} fill="url(#carenexusSparkFill)" />
        <path d={linePath} fill="none" stroke="#0B5D66" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {coords.map(c => (
          <g key={c.label}>
            <circle
              cx={c.x}
              cy={c.y}
              r={c.failed ? 4.5 : 3.5}
              fill={c.failed ? '#DC2626' : '#0B5D66'}
              stroke="#FFFFFF"
              strokeWidth="1.5"
            />
            <title>{`${c.label}: ${c.value} ms${c.failed ? ' (失败)' : ''}`}</title>
          </g>
        ))}
      </svg>
    </div>
  )
}
