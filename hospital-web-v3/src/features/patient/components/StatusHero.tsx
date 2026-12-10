import { relativeTime, waitingText } from '../../../app/evidence'
import { parseServerTime } from '../../../lib/types'

const STAGE_LABEL: Record<string, string> = {
  collecting: '正在收集症状',
  triaged: '已生成分诊建议',
  slot: '正在匹配号源',
  booked: '已预约门诊',
  waiting: '候诊中',
  done: '本次就医已完成'
}

export function StatusHero({
  stage, title, description, updatedAt, nextAction
}: {
  stage: string
  title?: string
  description?: string
  updatedAt?: string
  nextAction?: string
}) {
  const isWaiting = stage === 'waiting'
  const validTime = Boolean(updatedAt && Number.isFinite(parseServerTime(updatedAt)))
  const elapsed = validTime ? Date.now() - parseServerTime(updatedAt) : 0
  const shouldNudge = isWaiting && elapsed >= 24 * 60 * 60 * 1000

  return (
    <section className="v3-panel" aria-label="当前就医状态">
      <div className="v3-panel__body">
        <span className="text-xs font-medium text-muted">当前进展</span>
        <h2 className="mt-1 text-2xl font-semibold leading-tight">
          {title ?? STAGE_LABEL[stage] ?? '就医进行中'}
        </h2>
        {description && <p className="mt-1 text-sm text-muted v3-wrap">{description}</p>}
        {validTime && (
          <p className="mt-2 text-xs text-subtle">更新于 {relativeTime(updatedAt)}</p>
        )}
        {isWaiting && validTime && (
          <div role="status" className={`mt-3 rounded-sm px-3 py-2 text-xs ${shouldNudge ? 'bg-warning-soft text-warning' : 'bg-surface-muted text-muted'}`}>
            {waitingText(updatedAt)}
            {shouldNudge && ' · 如等待过久可联系服务台催办'}
          </div>
        )}
        {nextAction && (
          <p className="mt-3 text-sm font-medium text-action v3-wrap">下一步：{nextAction}</p>
        )}
      </div>
    </section>
  )
}
