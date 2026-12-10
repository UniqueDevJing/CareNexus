import { Bot, Wrench } from 'lucide-react'
import { asNumber, asText, dateText, humanStatus } from '../../../lib/types'
import type { Row } from '../../../lib/types'
import { runIdOf } from '../hooks/useAgentRuns'

const runLabel = (v: unknown) => ({ RUNNING: '运行中', DONE: '已完成', FAILED: '失败' } as Record<string, string>)[String(v)] || asText(v, '未提供状态')

export function RunTimeline({
  runs, toolLogs, activeId, onSelect
}: {
  runs: Row[]; toolLogs: Row[]; activeId: string | null; onSelect: (id: string) => void
}) {
  return (
    <section className="v3-panel" aria-label="Agent 执行时间线">
      <div className="v3-panel__head">
        <h2 className="text-sm font-semibold m-0">Agent 执行时间线</h2>
        <p className="text-xs text-muted mt-1 mb-0">点击运行记录，右侧证据台与工具瀑布流同步切换。</p>
      </div>
      <div className="v3-panel__body v3-scroll" style={{ maxHeight: 'min(70vh, 760px)' }}>
        {runs.length === 0 ? (
          <p className="text-sm text-muted text-center py-8">当前没有运行记录。</p>
        ) : (
          <ul className="v3-timeline">
            {runs.map(row => {
              const id = runIdOf(row)
              const active = id === activeId
              return (
                <li key={id ?? String(row.id)} className="v3-timeline__item">
                  <span className="v3-timeline__dot" aria-hidden />
                  <div className="v3-timeline__body min-w-0">
                    <button
                      type="button"
                      onClick={() => id && onSelect(id)}
                      aria-current={active ? 'true' : undefined}
                      className={`w-full text-left rounded-sm border p-3 min-w-0 ${
                        active ? 'border-action bg-action-soft' : 'border-line bg-surface hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="flex items-center gap-1.5 text-sm v3-wrap">
                          <Bot size={15} aria-hidden />
                          运行 #{asText(id)}
                        </strong>
                        <span className={`v3-pill ${row.status === 'FAILED' ? 'v3-pill--danger' : row.status === 'RUNNING' ? 'v3-pill--warning' : 'v3-pill--positive'}`}>
                          <i aria-hidden />
                          {runLabel(row.status)}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[11px] text-subtle flex flex-wrap gap-x-3 gap-y-1">
                        <span>{dateText(row.create_time)}</span>
                        <span>{asText(row.department, '未匹配科室')}</span>
                        <span>步骤 {asText(row.steps, '—')}</span>
                        <span>{asNumber(row.cost_ms)} ms</span>
                      </div>
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {toolLogs.length > 0 && (
          <div className="mt-5 pt-4 border-t border-line">
            <h3 className="text-xs font-semibold text-subtle mb-2 flex items-center gap-1.5">
              <Wrench size={14} aria-hidden />
              工具调用（{toolLogs.length}）
            </h3>
            <div className="flex flex-col gap-1.5">
              {toolLogs.slice(0, 12).map((row, i) => (
                <div key={String(row.id ?? i)} className="rounded-sm border border-line bg-surface-sunk px-2.5 py-2 text-[11px] min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="v3-wrap">{asText(row.tool_code)}</strong>
                    <span className={row.status === 'FAILED' ? 'text-danger' : 'text-success'}>
                      {humanStatus(row.status)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-subtle">
                    运行 #{asText(row.run_id)} · {asNumber(row.cost_ms)} ms
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
