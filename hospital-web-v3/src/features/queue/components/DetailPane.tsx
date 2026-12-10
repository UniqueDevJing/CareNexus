import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { asText, asRows, dateText, humanStatus, type Row } from '../../../lib/types'

const FIELDS: Array<[string, string]> = [
  ['patient_name', '患者姓名'], ['gender', '性别'], ['age', '年龄'],
  ['department', '科室'], ['doctor', '医生'], ['work_date', '就诊日期'],
  ['period', '时段'], ['chief_complaint', '主诉'], ['reason', '分诊说明']
]

export function DetailPane({
  selected, open, onOpenChange
}: {
  selected: Row | null
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  if (!selected) {
    return (
      <section className="v3-panel v3-col-evidence" aria-label="请求详情">
        <div className="v3-panel__body p-8 text-center text-sm text-muted">从左侧选择一条请求查看详情。</div>
      </section>
    )
  }

  const facts = asRows(selected.facts)

  const content = (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold m-0">请求详情</h2>
        <span className="v3-pill"><i aria-hidden />{humanStatus(selected.status)}</span>
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 m-0">
        {FIELDS.map(([key, label]) => {
          const value = selected[key]
          if (value === undefined || value === null || value === '') return null
          return (
            <div key={key} className="rounded-sm border border-line bg-surface-sunk p-2.5 min-w-0">
              <dt className="text-[11px] text-subtle">{label}</dt>
              <dd className="mt-1 text-sm v3-wrap m-0">{asText(value)}</dd>
            </div>
          )
        })}
      </dl>
      {facts.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-subtle mb-1.5">结构化事实 ({facts.length})</h3>
          <div className="flex flex-col gap-1.5">
            {facts.map((f, i) => (
              <div key={String(f.id ?? i)} className="rounded-sm border border-line p-2.5 text-xs min-w-0">
                <strong>{asText(f.label, `事实 ${i + 1}`)}</strong>
                <p className="mt-1 text-muted v3-wrap m-0">{asText(f.detail)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {asText(selected.create_time, '') && (
        <p className="text-[11px] text-subtle m-0">提交时间：{dateText(selected.create_time)}</p>
      )}
    </div>
  )

  return (
    <>
      {/* 桌面内联 */}
      <section className="v3-panel v3-col-evidence hidden md:block" aria-label="请求详情">
        <div className="v3-panel__body v3-scroll" style={{ maxHeight: 'min(72vh, 780px)' }}>
          {content}
        </div>
      </section>
      {/* 移动端抽屉 */}
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[var(--scrim)] z-40 md:hidden" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 md:hidden rounded-t-lg bg-surface border-t border-line p-5 max-h-[86vh] overflow-y-auto">
            <Dialog.Title className="sr-only">请求详情</Dialog.Title>
            <Dialog.Close className="absolute top-4 right-4 text-muted" aria-label="关闭详情">
              <X size={18} />
            </Dialog.Close>
            {content}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
