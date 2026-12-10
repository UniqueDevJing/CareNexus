import { asNumber, asText } from '../../../lib/types'
import type { Row } from '../../../lib/types'

/** 工具瀑布流：来自 ops/runs 的 toolLogs，按 runId 过滤。 */
export function TraceTimeline({ runId, toolLogs }: { runId: string | null; toolLogs: Row[] }) {
  const rows = toolLogs.filter(row => String(row.run_id ?? '') === runId)
  const maxCost = Math.max(1, ...rows.map(r => asNumber(r.cost_ms)))

  return (
    <section className="v3-panel" aria-label="工具调用瀑布流">
      <div className="v3-panel__head">
        <h2 className="text-sm font-semibold m-0">工具调用瀑布流</h2>
        <p className="text-xs text-muted mt-1 mb-0">条形长度按本次运行的步骤耗时归一化。</p>
      </div>
      <div className="v3-panel__body flex flex-col gap-2">
        {!runId || rows.length === 0 ? (
          <p className="text-sm text-muted text-center py-6">该运行没有工具调用记录。</p>
        ) : rows.map((row, i) => {
          const cost = asNumber(row.cost_ms)
          const failed = row.status === 'FAILED'
          return (
            <div key={String(row.id ?? i)} className="min-w-0">
              <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                <strong className="flex items-center gap-1.5 v3-wrap">
                  <span className={`v3-timeline__dot inline-block ${failed ? 'bg-danger' : 'bg-action'}`} aria-hidden style={{ width: 8, height: 8, margin: 0 }} />
                  {asText(row.tool_code)}
                </strong>
                <span className={failed ? 'text-danger' : 'text-muted'}>{cost} ms</span>
              </div>
              <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
                <div
                  className={`h-full rounded-full ${failed ? 'bg-danger' : 'bg-action'}`}
                  style={{ width: `${Math.max(3, (cost / maxCost) * 100)}%`, transition: 'width var(--dur-base) var(--ease-standard)' }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
