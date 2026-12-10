import { Search } from 'lucide-react'
import { asText, asNumber, humanStatus, dateText, type Row } from '../../../lib/types'
import { AsyncState } from '../../../ui'
import type { UseQueryResult } from '@tanstack/react-query'

export function QueueList({
  query, rows, selectedId, onSelect, search, onSearch
}: {
  query: UseQueryResult<Row[]>
  rows: Row[]
  selectedId: string | null
  onSelect: (id: string) => void
  search: string
  onSearch: (v: string) => void
}) {
  const filtered = rows.filter(row => {
    if (!search.trim()) return true
    const q = search.trim().toLowerCase()
    return asText(row.patient_name, '').toLowerCase().includes(q)
      || asText(row.chief_complaint, '').toLowerCase().includes(q)
  })

  return (
    <section className="v3-panel v3-col-queue" aria-label="队列列表">
      <div className="v3-panel__head flex flex-col gap-3">
        <h2 className="text-sm font-semibold m-0">待处理请求 ({filtered.length})</h2>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-2.5 text-subtle" aria-hidden />
          <input
            className="v3-input pl-8"
            placeholder="搜索姓名或主诉"
            value={search}
            onChange={e => onSearch(e.target.value)}
            aria-label="搜索队列"
          />
        </div>
      </div>
      <div className="v3-panel__body v3-scroll" style={{ maxHeight: 'min(68vh, 720px)' }}>
        <AsyncState
          pending={query.isPending}
          error={query.error}
          empty={filtered.length === 0}
          emptyTitle="当前没有待处理请求"
          onRetry={() => void query.refetch()}
        >
          <div className="flex flex-col gap-2">
            {filtered.map((row, i) => {
              const id = String(row.id ?? row.registration_id ?? row.request_id ?? i)
              const active = id === selectedId
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelect(id)}
                  aria-pressed={active}
                  className={`w-full text-left p-3 rounded-sm border min-w-0 ${
                    active ? 'border-action bg-action-soft' : 'border-line bg-surface hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm v3-wrap">{asText(row.patient_name, '未命名')}</strong>
                    <span className="v3-pill"><i aria-hidden />{humanStatus(row.status)}</span>
                  </div>
                  <p className="text-xs text-muted mt-1 v3-wrap">{asText(row.chief_complaint, '未填写主诉')}</p>
                  <div className="text-[11px] text-subtle mt-1.5">
                    {dateText(row.create_time)} · #{asNumber(row.registration_id ?? row.id)}
                  </div>
                </button>
              )
            })}
          </div>
        </AsyncState>
      </div>
    </section>
  )
}
