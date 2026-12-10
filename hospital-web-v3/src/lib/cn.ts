import { clsx, type ClassValue } from 'clsx'

/**
 * 类名合并。重制后不再使用 Tailwind 原子类，因此不需要 twMerge 去解冲突：
 * 类名由 console.css 的语义类构成，后写的覆盖前面的正是 CSS 原生行为。
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs)
}
