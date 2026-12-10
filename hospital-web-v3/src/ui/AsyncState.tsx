import { AlertCircle, LoaderCircle, RefreshCw, Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './Button'

type Props = {
  pending?: boolean
  error?: Error | null
  empty?: boolean
  emptyTitle?: string
  emptyDescription?: string
  onRetry?: () => void
  children: ReactNode
}

/** 四态统一入口：加载 / 空 / 错误 / 成功。状态不依赖颜色单独表达。 */
export function AsyncState({
  pending, error, empty, emptyTitle = '暂无数据', emptyDescription, onRetry, children
}: Props) {
  if (pending) {
    return (
      <div role="status" aria-live="polite" className="flex flex-col gap-2.5 p-4">
        <div className="flex items-center gap-2 text-xs text-muted">
          <LoaderCircle size={16} className="animate-spin" aria-hidden />
          正在读取数据
        </div>
        <div className="h-4 w-2/3 rounded-sm bg-surface-muted animate-pulse" />
        <div className="h-4 w-full rounded-sm bg-surface-muted animate-pulse" />
        <div className="h-4 w-4/5 rounded-sm bg-surface-muted animate-pulse" />
      </div>
    )
  }
  if (error) {
    return (
      <div role="alert" className="flex flex-col gap-2 p-4 rounded-sm bg-danger-soft text-danger text-xs">
        <div className="flex items-start gap-3">
          <AlertCircle size={18} className="shrink-0" aria-hidden />
          <div className="min-w-0 v3-wrap">
            <strong className="block font-semibold">数据暂时无法读取</strong>
            <span>{error.message}</span>
          </div>
        </div>
        {onRetry && (
          <Button size="sm" variant="danger" onClick={onRetry} className="self-start">
            <RefreshCw size={14} aria-hidden />
            重试
          </Button>
        )}
      </div>
    )
  }
  if (empty) {
    return (
      <div className="flex flex-col items-center gap-2 p-8 text-center">
        <Inbox size={20} className="text-subtle" aria-hidden />
        <strong className="text-sm">{emptyTitle}</strong>
        {emptyDescription && <p className="m-0 text-xs text-muted v3-wrap">{emptyDescription}</p>}
      </div>
    )
  }
  return <>{children}</>
}
