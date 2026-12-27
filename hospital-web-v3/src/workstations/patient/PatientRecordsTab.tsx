import { Pill } from 'lucide-react'
import { asArray, asNumber, asText, humanStatus, type Row } from '../../lib/types'
import { Badge, Button, EmptyState, ErrorState, Panel, PanelHeader } from '../../components/ui/primitives'
import { VirtualList } from '../../components/ui/VirtualList'

export interface PatientRecordsTabProps {
  recordRows: Row[]
  recordsIsError: boolean
  recordsHasNextPage: boolean
  recordsIsFetchingNextPage: boolean
  onRetryRecords: () => void
  onLoadMoreRecords: () => void
  examsData: unknown
  examsIsError: boolean
  onRetryExams: () => void
  prescriptionsData: unknown
  prescriptionsIsError: boolean
  onRetryPrescriptions: () => void
}

export function PatientRecordsTab({
  recordRows,
  recordsIsError,
  recordsHasNextPage,
  recordsIsFetchingNextPage,
  onRetryRecords,
  onLoadMoreRecords,
  examsData,
  examsIsError,
  onRetryExams,
  prescriptionsData,
  prescriptionsIsError,
  onRetryPrescriptions
}: PatientRecordsTabProps) {
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel>
        <PanelHeader title="门诊病历记录" />
        <div className="space-y-2 p-4">
          {recordsIsError ? (
            <ErrorState title="病历加载失败" onRetry={onRetryRecords} />
          ) : recordRows.length === 0 ? (
            <EmptyState title="暂无病历" />
          ) : (
            <VirtualList
              items={recordRows}
              estimateSize={88}
              ariaLabel="门诊病历记录列表"
              getKey={(rec, i) => asNumber(rec.id) || i}
              renderItem={rec => (
                <div className="rounded border border-line bg-raised p-3 text-xs space-y-1">
                  <div className="font-semibold text-ink">{asText(rec.diagnosis, '门诊接诊')}</div>
                  <div className="text-ink-secondary">主诉：{asText(rec.chief_complaint)}</div>
                  <div className="text-ink-tertiary">医嘱：{asText(rec.treatment)}</div>
                </div>
              )}
            />
          )}
          {recordsHasNextPage && (
            <Button variant="ghost" disabled={recordsIsFetchingNextPage} onClick={onLoadMoreRecords}>
              {recordsIsFetchingNextPage ? '加载中…' : '加载更多病历'}
            </Button>
          )}
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="检查检验单" />
        <div className="space-y-2 p-4">
          {examsIsError ? (
            <ErrorState title="检查检验单加载失败" onRetry={onRetryExams} />
          ) : asArray(examsData).length === 0 ? (
            <EmptyState title="暂无检查检验项目" />
          ) : (
            asArray(examsData).map((ex, i) => (
              <div key={i} className="rounded border border-line bg-raised p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">{asText(ex.item_name)}</span>
                  <Badge tone={asText(ex.status) === 'DONE' ? 'verified' : 'caution'}>{humanStatus(asText(ex.status))}</Badge>
                </div>
                <div className="text-ink-secondary">结果：{asText(ex.result_text, '等待医技回传结果')}</div>
              </div>
            ))
          )}
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="电子处方明细" />
        <div className="space-y-2 p-4">
          {prescriptionsIsError ? (
            <ErrorState title="处方加载失败" onRetry={onRetryPrescriptions} />
          ) : asArray(prescriptionsData).length === 0 ? (
            <EmptyState title="暂无处方" />
          ) : (
            asArray(prescriptionsData).map((rx, idx) => {
              const items = asArray(rx.items)
              return (
                <div key={idx} className="rounded border border-line bg-raised p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Pill className="h-3.5 w-3.5 text-signal" />
                      处方 #{asText(rx.id)}
                    </span>
                    <Badge tone="verified">{humanStatus(asText(rx.status, 'ISSUED'))}</Badge>
                  </div>
                  {items.length > 0 ? (
                    items.map((it, j) => (
                      <div key={j} className="rounded bg-surface px-2 py-1 text-[11px] text-ink-secondary">
                        {asText(it.drug_name)} × {asText(it.quantity)} · {asText(it.dosage)} · {asText(it.frequency)}
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-ink-tertiary">请至药房核对用药清单</div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </Panel>
    </div>
  )
}
