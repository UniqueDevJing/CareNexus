import type { HTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/cn'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'border-[var(--line)] bg-[var(--surface-sunk)] text-[var(--muted)]',
        teal: 'border-[var(--action)]/25 bg-[var(--action-soft)] text-[var(--action)]',
        success: 'border-[var(--success)]/25 bg-[var(--success-soft)] text-[var(--success)]',
        warning: 'border-[var(--warning)]/30 bg-[var(--warning-soft)] text-[var(--warning)]',
        danger: 'border-[var(--danger)]/25 bg-[var(--danger-soft)] text-[var(--danger)]',
        outline: 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)]'
      }
    },
    defaultVariants: { variant: 'default' }
  }
)

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
