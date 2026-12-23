import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cva, type VariantProps } from 'class-variance-authority'
import { AlertTriangle, Loader2, Sparkles, X } from 'lucide-react'
import { cn } from '../../lib/cn'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:pointer-events-none disabled:opacity-50 cursor-pointer whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-surface text-ink border border-line-strong hover:bg-hover',
        primary: 'bg-signal text-on-signal hover:bg-signal-strong border border-signal',
        ai: 'bg-agent-wash text-agent border border-agent-line hover:bg-agent/10',
        critical: 'bg-critical text-on-signal hover:opacity-90 border border-critical',
        caution: 'bg-caution-wash text-caution border border-caution-line hover:bg-caution/10',
        verified: 'bg-verified-wash text-verified border border-verified-line hover:bg-verified/10',
        ghost: 'text-ink-secondary hover:bg-hover hover:text-ink'
      },
      size: {
        xs: 'h-7 px-2 text-[11px]',
        sm: 'h-8 px-2.5 text-xs',
        md: 'h-9 px-3.5 text-xs',
        lg: 'h-10 px-4 text-sm'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'sm'
    }
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      type={props.type ?? 'button'}
      disabled={disabled || loading}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
      {children}
    </button>
  )
)
Button.displayName = 'Button'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-tight border whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'bg-raised text-ink-secondary border-line',
        signal: 'bg-signal-wash text-signal border-signal-line',
        ai: 'bg-agent-wash text-agent border-agent-line',
        critical: 'bg-critical-wash text-critical border-critical-line',
        caution: 'bg-caution-wash text-caution border-caution-line',
        verified: 'bg-verified-wash text-verified border-verified-line'
      }
    },
    defaultVariants: {
      tone: 'neutral'
    }
  }
)

export function Badge({
  tone,
  className,
  children
}: VariantProps<typeof badgeVariants> & { className?: string; children: React.ReactNode }) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>
}

export function AiBadge({ label = 'AI 辅助生成' }: { label?: string }) {
  return (
    <Badge tone="ai">
      <Sparkles className="h-3 w-3" />
      {label}
    </Badge>
  )
}

export function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <section
      className={cn(
        'rounded-md border border-line bg-surface shadow-[var(--shadow-card)] transition-colors duration-150',
        className
      )}
    >
      {children}
    </section>
  )
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('cx-skeleton h-4 w-full', className)} />
}

export function PanelHeader({
  title,
  subtitle,
  action,
  className
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3 border-b border-line bg-head/50 px-4 py-2.5', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink">{title}</div>
        {subtitle ? <div className="mt-0.5 text-[11px] text-ink-tertiary">{subtitle}</div> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  )
}

export function MetricTile({
  label,
  value,
  hint,
  tone = 'neutral'
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  tone?: 'neutral' | 'signal' | 'verified' | 'caution' | 'critical' | 'ai'
}) {
  const toneBorder: Record<string, string> = {
    neutral: 'border-l-line-strong',
    signal: 'border-l-signal',
    verified: 'border-l-verified',
    caution: 'border-l-caution',
    critical: 'border-l-critical',
    ai: 'border-l-agent'
  }
  return (
    <div className={cn('rounded-md border border-line border-l-2 bg-surface px-3.5 py-2.5', toneBorder[tone])}>
      <div className="text-[11px] font-medium text-ink-tertiary">{label}</div>
      <div className="mt-1 text-lg font-semibold tracking-tight text-ink tabular-nums">{value}</div>
      {hint ? <div className="mt-0.5 text-[11px] text-ink-faint">{hint}</div> : null}
    </div>
  )
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-signal focus:outline-none disabled:bg-inset disabled:opacity-60',
        className
      )}
      {...props}
    />
  )
)
Input.displayName = 'Input'

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'w-full rounded-md border border-line-strong bg-surface px-2.5 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-signal focus:outline-none disabled:bg-inset disabled:opacity-60',
        className
      )}
      {...props}
    />
  )
)
Textarea.displayName = 'Textarea'

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-xs text-ink focus:border-signal focus:outline-none disabled:bg-inset disabled:opacity-60',
        className
      )}
      {...props}
    />
  )
)
Select.displayName = 'Select'

export function Field({
  label,
  hint,
  required,
  children,
  className
}: {
  label: string
  hint?: string
  required?: boolean
  children: React.ReactNode
  className?: string
}) {
  return (
    <label className={cn('block space-y-1', className)}>
      <span className="flex items-center gap-1 text-[11px] font-medium text-ink-secondary">
        {label}
        {required ? <span className="text-critical">*</span> : null}
      </span>
      {children}
      {hint ? <span className="block text-[11px] text-ink-faint">{hint}</span> : null}
    </label>
  )
}

export function Drawer({
  open,
  onOpenChange,
  title,
  subtitle,
  children,
  wide = false
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  children: React.ReactNode
  wide?: boolean
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim backdrop-blur-[1px]" />
        <Dialog.Content
          className={cn(
            'fixed top-0 right-0 z-50 flex h-full w-full flex-col border-l border-line-strong bg-surface shadow-xl focus:outline-none',
            wide ? 'max-w-2xl' : 'max-w-lg'
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line bg-head/60 px-5 py-3.5">
            <div>
              <Dialog.Title className="text-sm font-semibold text-ink">{title}</Dialog.Title>
              {subtitle ? <Dialog.Description className="mt-0.5 text-xs text-ink-tertiary">{subtitle}</Dialog.Description> : null}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭"
                className="rounded p-1 text-ink-tertiary hover:bg-hover hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export const Tabs = TabsPrimitive.Root

export function TabsList({ className, ...props }: React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn('inline-flex items-center gap-1 border-b border-line bg-head/40 px-2 pt-1', className)}
      {...props}
    />
  )
}

export function TabsTrigger({ className, ...props }: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-xs font-medium text-ink-tertiary transition-colors hover:text-ink data-[state=active]:border-signal data-[state=active]:bg-surface data-[state=active]:text-signal cursor-pointer',
        className
      )}
      {...props}
    />
  )
}

export const TabsContent = TabsPrimitive.Content

export function EmptyState({
  icon,
  title,
  description,
  action
}: {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="cx-fade-up flex flex-col items-center justify-center rounded-md border border-dashed border-line-strong bg-raised/60 px-6 py-10 text-center">
      {icon ? <div className="mb-2.5 text-ink-faint">{icon}</div> : null}
      <div className="text-xs font-semibold text-ink-secondary">{title}</div>
      {description ? <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-ink-tertiary">{description}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}

/** 查询失败态：与空态严格区分，失败不得被空列表/0/¥0.00 冒充；带重试入口。 */
export function ErrorState({
  title = '数据加载失败',
  description,
  onRetry
}: {
  title?: string
  description?: string
  onRetry?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-md border border-dashed border-critical-line bg-critical-wash/40 px-6 py-10 text-center"
    >
      <div className="mb-2.5 text-critical"><AlertTriangle className="h-5 w-5" aria-hidden="true" /></div>
      <div className="text-xs font-semibold text-critical">{title}</div>
      <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-ink-tertiary">
        {description || '服务暂时不可用，当前显示的不是空数据。请重试；持续失败请联系管理员。'}
      </p>
      {onRetry ? (
        <div className="mt-3">
          <Button size="sm" onClick={onRetry}>重试</Button>
        </div>
      ) : null}
    </div>
  )
}

/**
 * 高风险动作二次确认（退号、发药、终审、签署、停诊、充值、评测等）。
 * pending 期间禁用确认与关闭，防重复提交。
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  loading = false,
  onConfirm
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void
}) {
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!loading) onOpenChange(next) }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-scrim backdrop-blur-[1px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-md border border-line-strong bg-surface p-5 shadow-xl focus:outline-none">
          <Dialog.Title className="text-sm font-semibold text-ink">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="mt-1.5 text-xs leading-relaxed text-ink-tertiary">{description}</Dialog.Description>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <Button disabled={loading} onClick={() => onOpenChange(false)}>{cancelLabel}</Button>
            <Button variant={danger ? 'critical' : 'primary'} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function LoadingState({ label = '正在同步临床数据…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="cx-fade-up space-y-3 py-6">
      <div className="flex items-center justify-center gap-2 text-xs text-ink-tertiary">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-signal" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="mx-auto max-w-md space-y-2 px-4">
        <SkeletonBlock className="h-3.5 w-3/4" />
        <SkeletonBlock className="h-3.5 w-full" />
        <SkeletonBlock className="h-3.5 w-5/6" />
      </div>
    </div>
  )
}
