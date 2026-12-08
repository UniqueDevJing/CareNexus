import type { HTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/cn'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
        teal: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0B5D66]',
        success: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]',
        warning: 'border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]',
        danger: 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]',
        outline: 'border-[#CBD5E1] bg-white text-[#334155]'
      }
    },
    defaultVariants: { variant: 'default' }
  }
)

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
