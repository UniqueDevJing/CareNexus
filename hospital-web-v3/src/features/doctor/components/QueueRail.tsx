import { Search, RefreshCw } from 'lucide-react'
import { asRows, asNumber, asText, dateText, periodText, humanStatus, registrationStatus, type Row } from '../../../lib/types'
import { Button } from '../../../ui'
import { AsyncState } from '../../../ui'
import type { UseQueryResult } from '@tanstack/react-query'

type Props = {
  query: UseQueryResult<Row[]>
  rows: Row[]
  selectedId: number | null
  onSelect: (id: number) => void
  search: string
  onSearch: (v: string) => void
}

export function QueueRail({ query, rows, selectedId, onSelect, search, onSearch }: Props) {
  const filtered = rows.filter(row => {
    if (!search.trim()) return true
    const q = search.trim().toLowerCase()
    return asText(row.patient_name, '').toLowerCase().includes(q)
      || asText(row.chief_complaint, '').toLowerCase().includes(q)
      || String(row.registration_id ?? '').includes(q)
  })

  return (
    <section className="v3-panel v3-col-queue" aria-label="今日候诊队列">
      <div className="v3-panel__head flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold m-0">今日候诊 ({filtered.length})</h2>
          <Button size="sm" onClick={() => void query.refetch()} aria-label="刷新队列">
            <RefreshCw size={14} aria-hidden />
            刷新
          </Button>
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-2.5 text-subtle" aria-hidden />
          <input
            className="v3-input pl-8"
            placeholder="搜索姓名或主诉"
            value={search}
            onChange={e => onSearch(e.target.value)}
            aria-label="搜索候诊患者"
          />
        </div>
      </div>
      <div className="v3-panel__body v3-scroll" style={{ maxHeight: 'min(68vh, 720px)' }}>
        <AsyncState
          pending={query.isPending}
          error={query.error}
          empty={filtered.length === 0}
          emptyTitle="暂无待诊患者"
          emptyDescription="当前条件下没有匹配的挂号单。"
          onRetry={() => void query.refetch()}
        >
          <div className="flex flex-col gap-2">
            {filtered.map(row => {
              const regId = asNumber(row.registration_id)
              const active = regId === selectedId
              const st = registrationStatus(row)
              return (
                <button
                  key={regId}
                  type="button"
                  onClick={() => onSelect(regId)}
                  aria-pressed={active}
                  className={`w-full text-left p-3 rounded-md border transition-colors min-w-0 ${
                    active
                      ? 'border-action bg-action-soft'
                      : 'border-line bg-surface hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm font-semibold v3-wrap">{asText(row.patient_name)}</strong>
                    <span className={`v3-pill ${st === 'DONE' ? 'v3-pill--positive' : row.red_flag ? 'v3-pill--danger' : ''}`}>
                      <i aria-hidden />
                      {humanStatus(st)}
                    </span>
                  </div>
                  <p className="text-xs text-muted mt-1 v3-wrap">{asText(row.chief_complaint, '未填写主诉')}</p>
                  <div className="flex items-center justify-between mt-1.5 text-[11px] text-subtle">
                    <span>{dateText(row.work_date)} {periodText(row.period)}</span>
                    <span>#{regId}</span>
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
