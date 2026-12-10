import { cloneElement, isValidElement, useId } from 'react'
import type { CSSProperties, ReactElement, ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes } from 'react'
import { AlertTriangle, ChevronRight, Info, Loader2, MinusCircle, SearchX, ShieldAlert, Sparkles, Timer } from 'lucide-react'
import { cn } from '../lib/cn'

/* ============================================================================
   CareNexus Console · 原语层
   与旧 components/Primitives.tsx 无任何关系：全新实现，只消费 console.css 的类。
   ========================================================================== */

export type Tone = 'neutral' | 'critical' | 'caution' | 'verified' | 'info' | 'signal'

/* ------------------------------------------------------------------ Pill */
export function Pill({
  tone = 'neutral',
  variant,
  noDot,
  children,
  className,
  title
}: {
  tone?: Tone
  variant?: 'outline'
  noDot?: boolean
  children: ReactNode
  className?: string
  title?: string
}) {
  return (
    <span
      className={cn('cx-pill', className)}
      data-tone={tone === 'neutral' ? undefined : tone}
      data-variant={variant}
      data-nodot={noDot ? 'true' : undefined}
      title={title}
    >
      {children}
    </span>
  )
}

/* ------------------------------------------------------------------- Key */
export function Key({ children, tone }: { children: ReactNode; tone?: 'signal' }) {
  return <kbd className="cx-key" data-tone={tone}>{children}</kbd>
}

/* ---------------------------------------------------------------- Button */
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'critical' | 'ghost' | 'quiet'
  size?: 'sm' | 'md' | 'icon' | 'icon-sm'
  block?: boolean
  icon?: ReactNode
}

export function Button({ variant = 'default', size = 'md', block, icon, children, className, ...rest }: ButtonProps) {
  return (
    <button
      className={cn('cx-btn', className)}
      data-variant={variant === 'default' ? undefined : variant}
      data-size={size === 'md' ? undefined : size}
      data-block={block ? 'true' : undefined}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({ label, icon, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: ReactNode }) {
  return (
    <button className={cn('cx-iconbtn', className)} aria-label={label} title={label} {...rest}>
      {icon}
    </button>
  )
}

/* ---------------------------------------------------------------- 排版块 */
export function Micro({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={cn('t-micro', className)} style={style}>{children}</div>
}

export function Meta({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={cn('t-meta', className)} style={style}>{children}</div>
}

/* --------------------------------------------------------------- 表单域 */
/**
 * 表单域：label 必须真正关联到控件，否则屏幕阅读器与自动化都读不到字段名。
 * 这里用 useId + cloneElement 注入 id / aria-describedby，
 * 而不是把控件包进 <label>——包进去会把控件尺寸压成标签样式。
 */
export function Field({
  label,
  required,
  hint,
  error,
  children
}: {
  label: string
  required?: boolean
  hint?: string
  error?: string
  children: ReactNode
}) {
  const autoId = useId()
  const describedBy = hint || error ? `${autoId}-help` : undefined

  let control = children
  let controlId = autoId
  if (isValidElement(children)) {
    const props = children.props as { id?: string; 'aria-describedby'?: string }
    controlId = props.id ?? autoId
    control = cloneElement(children as ReactElement<Record<string, unknown>>, {
      id: controlId,
      'aria-describedby': props['aria-describedby'] ?? describedBy
    })
  }

  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={controlId}>
        {label}
        {required ? <span className="cx-label-req" aria-hidden="true">*</span> : null}
      </label>
      {control}
      {error ? (
        <div className="cx-error" id={describedBy} role="alert">{error}</div>
      ) : hint ? (
        <div className="cx-help" id={describedBy}>{hint}</div>
      ) : null}
    </div>
  )
}

export function TextInput({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cn('cx-input', className)} aria-invalid={invalid ? 'true' : undefined} {...rest} />
}

export function TextArea({ className, invalid, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea className={cn('cx-textarea', className)} aria-invalid={invalid ? 'true' : undefined} {...rest} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn('cx-select', className)} {...rest}>
      {children}
    </select>
  )
}

/* -------------------------------------------------------------- 空/载态 */
export function Empty({
  icon,
  title,
  desc,
  action,
  compact
}: {
  icon?: ReactNode
  title: string
  desc?: string
  action?: ReactNode
  /**
   * 工作区内部的「这里没有明细」是一条提示，不是一屏内容。
   * 默认的居中空态会把半屏让给一句话，医生滚到那一节会以为页面加载失败。
   */
  compact?: boolean
}) {
  return (
    <div className="cx-empty" data-compact={compact ? 'true' : undefined}>
      <div className="cx-empty-icon" aria-hidden="true">{icon ?? <SearchX />}</div>
      <div className="cx-empty-body">
        <div className="cx-empty-title">{title}</div>
        {desc ? <p className="cx-empty-desc">{desc}</p> : null}
        {action}
      </div>
    </div>
  )
}

export function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" style={{ padding: 'var(--s6)' }}>
      <div className="sr-only cx-sr">{label}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s4)' }}>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="cx-skel" style={{ height: i === 0 ? 18 : 12, width: i === 0 ? '46%' : `${86 - i * 16}%` }} />
        ))}
      </div>
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="cx-empty" role="alert">
      <div className="cx-empty-icon" style={{ color: 'var(--critical)' }}>
        <ShieldAlert />
      </div>
      <div className="cx-empty-title" style={{ color: 'var(--critical)' }}>数据没能加载</div>
      <p className="cx-empty-desc">{message}</p>
      {onRetry ? <Button size="sm" onClick={onRetry}>重试</Button> : null}
    </div>
  )
}

/* ------------------------------------------------------------- 文档章节 */
export function Section({
  id,
  title,
  index,
  aside,
  children
}: {
  id?: string
  title: string
  index?: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="cx-section" id={id}>
      <header className="cx-section-head">
        {index ? <span className="cx-section-num">{index}</span> : null}
        <h2 className="cx-section-title">{title}</h2>
        <span className="cx-section-line" aria-hidden="true" />
        {aside}
      </header>
      <div className="cx-section-body">{children}</div>
    </section>
  )
}

/* ---------------------------------------------------------------- 度量条 */
export function Metric({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="cx-metric">
      <div className="cx-metric-label">{label}</div>
      <div className="cx-metric-value">{value}</div>
      {sub ? <div className="cx-metric-sub">{sub}</div> : null}
    </div>
  )
}

/* -------------------------------------------------------- 置信三档表示 */
export type ConfTier = 'high' | 'mid' | 'low' | 'none'

export const confTierOf = (confidence: { redFlag: boolean; tool: boolean; knowledge: boolean; slot: boolean } | undefined): ConfTier => {
  if (!confidence) return 'none'
  const n = [confidence.redFlag, confidence.tool, confidence.knowledge, confidence.slot].filter(Boolean).length
  if (n === 4) return 'high'
  if (n >= 2) return 'mid'
  return 'low'
}

export const CONF_LABEL: Record<ConfTier, string> = {
  high: '证据齐备',
  mid: '证据部分',
  low: '证据薄弱',
  none: '无证据'
}

export function ConfidenceDots({ tier, showLabel }: { tier: ConfTier; showLabel?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s3)' }} title={`置信：${CONF_LABEL[tier]}`}>
      <span className="cx-conf" data-tier={tier} aria-hidden="true">
        <span className="cx-conf-seg" />
        <span className="cx-conf-seg" />
        <span className="cx-conf-seg" />
      </span>
      {showLabel ? <span className="t-meta">{CONF_LABEL[tier]}</span> : null}
    </span>
  )
}

/* --------------------------------------------------------- 失败态横幅 */
export type FailureKind = 'DEGRADED' | 'NO_EVIDENCE' | 'TIMEOUT' | 'STALE'

const RIBBON_META: Record<FailureKind, { title: string; icon: ReactNode; hint: string }> = {
  DEGRADED: {
    title: 'Agent 降级运行',
    icon: <AlertTriangle />,
    hint: '部分工具没能完成，结论只覆盖已核验的部分。请人工补齐后再决策。'
  },
  NO_EVIDENCE: {
    title: '没有取到证据',
    icon: <MinusCircle />,
    hint: '这不是「检查通过」，而是「没查到」。不能当成正常结果使用。'
  },
  TIMEOUT: {
    title: 'Agent 执行超时',
    icon: <Timer />,
    hint: '链路在限定时间内没有返回，当前页面不包含本次运行的任何结论。'
  },
  STALE: {
    title: '证据已过期',
    icon: <Info />,
    hint: '产生证据之后患者信息有更新，需要重新运行才能作为依据。'
  }
}

export function Ribbon({ kind, title, children }: { kind: FailureKind; title?: string; children?: ReactNode }) {
  const meta = RIBBON_META[kind]
  return (
    <div className="cx-ribbon" data-kind={kind} role="status">
      <span className="cx-ribbon-icon" aria-hidden="true">{meta.icon}</span>
      <div>
        <div className="cx-ribbon-title">{title ?? meta.title}</div>
        <div>{children ?? meta.hint}</div>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------- Agent 状态条 */
export function AgentLine({ state, children }: { state: 'idle' | 'busy' | 'degraded' | 'down'; children: ReactNode }) {
  return (
    <span className="cx-agent-line" data-state={state === 'idle' ? undefined : state}>
      <span className="cx-agent-dot" aria-hidden="true" />
      {children}
    </span>
  )
}

/* ------------------------------------------------------------- Agent 标记 */
export function AgentBadge({ children = 'Agent' }: { children?: ReactNode }) {
  return (
    <span
      className="cx-pill"
      data-tone="signal"
      data-nodot="true"
      style={{ height: 17, padding: '0 6px', fontSize: 'var(--fs-micro)', fontWeight: 600 }}
    >
      <Sparkles style={{ width: 9, height: 9 }} aria-hidden="true" />
      {children}
    </span>
  )
}

/* ---------------------------------------------------------------- 展开器 */
export function Disclosure({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="cx-claim-disclose" aria-expanded={open} onClick={onClick}>
      <ChevronRight aria-hidden="true" />
      {children}
    </button>
  )
}

/* ---------------------------------------------------------------- 转圈 */
export function Spinner({ size = 14 }: { size?: number }) {
  return <Loader2 style={{ width: size, height: size }} className="cx-spin" aria-hidden="true" />
}
