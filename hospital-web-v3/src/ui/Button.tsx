import { cva, type VariantProps } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

export const buttonStyle = cva(
  'inline-flex items-center justify-center gap-2 rounded-sm border font-semibold leading-none transition-all duration-fast ease-standard disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0',
  {
    variants: {
      variant: {
        primary: 'border-action bg-action text-brand-on-dark hover:bg-action-dark',
        quiet: 'border-line bg-surface text-text hover:border-line-strong hover:bg-surface-muted',
        outline: 'border-action bg-transparent text-action hover:bg-action-soft',
        danger: 'border-danger bg-danger-soft text-danger hover:brightness-95'
      },
      size: {
        sm: 'h-sm px-2.5 text-xs',
        md: 'h-md px-3.5 text-sm',
        lg: 'h-lg px-4 text-md'
      },
      full: { true: 'w-full', false: '' }
    },
    defaultVariants: { variant: 'quiet', size: 'md', full: false }
  }
)

type Props = ButtonHTMLAttributes<HTMLButtonElement>
  & VariantProps<typeof buttonStyle>
  & { children: ReactNode }

export function Button({ variant, size, full, className, type = 'button', ...rest }: Props) {
  return <button type={type} {...rest} className={twMerge(buttonStyle({ variant, size, full }), className)} />
}
