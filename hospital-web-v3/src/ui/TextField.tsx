import type { InputHTMLAttributes, TextareaHTMLAttributes, ReactNode } from 'react'

type FieldProps = { label: string; hint?: string; error?: string }

export function TextField({
  label, hint, error, children, className, ...rest
}: FieldProps & InputHTMLAttributes<HTMLInputElement> & { children?: ReactNode }) {
  return (
    <label className="v3-field">
      <span className="v3-field__label">{label}</span>
      {children ?? (
        <input {...rest} className={`v3-input ${className ?? ''}`} aria-invalid={Boolean(error)} />
      )}
      {error
        ? <span role="alert" className="text-xs text-danger">{error}</span>
        : hint && <span className="text-[11px] text-subtle">{hint}</span>}
    </label>
  )
}

export function TextArea({
  label, hint, error, className, ...rest
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <TextField label={label} hint={hint} error={error}>
      <textarea
        {...rest}
        className={`v3-input min-h-20 resize-y ${className ?? ''}`}
        aria-invalid={Boolean(error)}
      />
    </TextField>
  )
}
