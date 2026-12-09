import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { ApiError } from '../lib/api'
import { asText } from '../lib/types'
import { Skeleton } from './ui/skeleton'

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: ReactNode }) {
  return <header className="page-header"><div className="page-header-copy">{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="page-header-actions">{actions}</div>}</header>
}

export function SectionHeading({ eyebrow, title, meta, actions }: { eyebrow?: string; title: string; meta?: ReactNode; actions?: ReactNode }) {
  return <div className="section-heading"><div className="section-heading-copy">{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2>{meta && <p>{meta}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>
}

export function StatusPill({ value, tone = 'neutral' }: { value: ReactNode; tone?: 'neutral' | 'positive' | 'warning' | 'danger' | 'accent' }) {
  return <span className={`status-pill status-pill--${tone}`}><i />{value}</span>
}

export function Metric({ label, value, note, tone = 'neutral' }: { label: string; value: ReactNode; note?: string; tone?: 'neutral' | 'positive' | 'warning' | 'danger' }) {
  return <div className={`metric-card metric-card--${tone}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{children}</section>
}

export function QueryState<T>({ query, onRetry, children }: { query: UseQueryResult<T>; onRetry?: () => void; children: ReactNode }) {
  if (query.isPending) {
    return (
      <div className="query-state flex-col items-stretch gap-2.5" role="status" aria-live="polite">
        <div className="flex items-center gap-2 text-xs text-[var(--subtle)]">
          <LoaderCircle className="spin" size={16} />
          <span>正在读取业务数据</span>
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    )
  }
  if (query.isError) {
    const forbidden = query.error instanceof ApiError && query.error.status === 403
    return <div className="query-state query-state--error" role="alert"><AlertCircle size={20} /><div><strong>{forbidden ? '当前角色无权访问这部分数据' : '数据暂时无法读取'}</strong><span>{query.error instanceof Error ? query.error.message : '请稍后重试'}</span></div>{onRetry && <button type="button" className="button button--quiet" onClick={onRetry}><RefreshCw size={15} />重试</button>}</div>
  }
  return <>{children}</>
}

export function EmptyState({ icon, title, description }: { icon?: ReactNode; title: string; description: string }) {
  return <div className="empty-state">{icon && <div className="empty-icon">{icon}</div>}<strong>{title}</strong>{description && <p>{description}</p>}</div>
}

export function KeyValue({ label, value, muted = false }: { label: string; value: unknown; muted?: boolean }) {
  return <div className={`key-value ${muted ? 'key-value--muted' : ''}`}><span>{label}</span><strong>{asText(value)}</strong></div>
}

export function SuccessNotice({ children }: { children: ReactNode }) {
  return <div className="notice notice--success"><CheckCircle2 size={16} />{children}</div>
}

export function ProcessingNotice({ children }: { children: ReactNode }) {
  return <div className="notice notice--processing" role="status" aria-live="polite"><LoaderCircle className="spin" size={16} />{children}</div>
}
