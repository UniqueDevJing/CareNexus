import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { asText } from '../lib/types'

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: ReactNode }) {
  return <header className="page-header"><div><h1>{title}</h1></div>{actions && <div className="page-header-actions">{actions}</div>}</header>
}

export function SectionHeading({ eyebrow, title, meta, actions }: { eyebrow?: string; title: string; meta?: ReactNode; actions?: ReactNode }) {
  return <div className="section-heading"><div><h2>{title}</h2>{meta && typeof meta !== 'string' && <p>{meta}</p>}</div>{actions && <div className="section-actions">{actions}</div>}</div>
}

export function StatusPill({ value, tone = 'neutral' }: { value: ReactNode; tone?: 'neutral' | 'positive' | 'warning' | 'danger' | 'accent' }) {
  return <span className={`status-pill status-pill--${tone}`}><i />{value}</span>
}

export function Metric({ label, value, note, tone = 'neutral' }: { label: string; value: ReactNode; note?: string; tone?: 'neutral' | 'positive' | 'warning' | 'danger' }) {
  return <div className={`metric-card metric-card--${tone}`}><span>{label}</span><strong>{value}</strong></div>
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{children}</section>
}

export function QueryState<T>({ query, onRetry, children }: { query: UseQueryResult<T>; onRetry?: () => void; children: ReactNode }) {
  if (query.isLoading) return <div className="query-state"><LoaderCircle className="spin" size={20} /><span>正在读取业务数据</span></div>
  if (query.isError) return <div className="query-state query-state--error"><AlertCircle size={20} /><div><strong>数据暂时无法读取</strong><span>{query.error instanceof Error ? query.error.message : '请稍后重试'}</span></div>{onRetry && <button className="button button--quiet" onClick={onRetry}><RefreshCw size={15} />重试</button>}</div>
  return <>{children}</>
}

export function EmptyState({ icon, title, description }: { icon?: ReactNode; title: string; description: string }) {
  return <div className="empty-state">{icon && <div className="empty-icon">{icon}</div>}<strong>{title}</strong></div>
}

export function KeyValue({ label, value, muted = false }: { label: string; value: unknown; muted?: boolean }) {
  return <div className={`key-value ${muted ? 'key-value--muted' : ''}`}><span>{label}</span><strong>{asText(value)}</strong></div>
}

export function SuccessNotice({ children }: { children: ReactNode }) {
  return <div className="notice notice--success"><CheckCircle2 size={16} />{children}</div>
}
