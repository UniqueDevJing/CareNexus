import { RefreshCw } from 'lucide-react'
import { Button } from '../../../ui'
import type { Row } from '../../../lib/types'

/** 队列动作区：写操作集中在此，危险操作二次确认。 */
export function ActionBar({
  selected, onRefresh, onConfirm, busy
}: {
  selected: Row | null
  onRefresh: () => void
  onConfirm?: (row: Row) => void
  busy?: boolean
}) {
  return (
    <section className="v3-panel v3-col-action" aria-label="队列操作">
      <div className="v3-panel__head">
        <h2 className="text-sm font-semibold m-0">处理操作</h2>
      </div>
      <div className="v3-panel__body flex flex-col gap-3">
        {!selected ? (
          <p className="text-sm text-muted text-center py-6">请先选择一条请求。</p>
        ) : (
          <>
            <p className="text-xs text-muted v3-wrap">
              当前选中：{String(selected.patient_name ?? '未命名')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={onRefresh} disabled={busy}>
                <RefreshCw size={15} aria-hidden />
                刷新队列
              </Button>
              {onConfirm && (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('确认处理这条请求？该操作不可撤销。')) onConfirm(selected)
                  }}
                >
                  确认处理
                </Button>
              )}
            </div>
            <p className="text-[11px] text-subtle m-0">
              完整分诊、加号、改约等写操作请在 v2 工作台执行；v3 聚焦查看与证据一致性。
            </p>
          </>
        )}
      </div>
    </section>
  )
}
