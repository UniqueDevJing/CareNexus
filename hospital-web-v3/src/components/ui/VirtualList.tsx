import { useRef, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from '../../lib/cn'

/** 超过此条数才虚拟化；短列表保持普通渲染，保留查找/读屏完整语义。 */
export const VIRTUALIZE_THRESHOLD = 30

export function shouldVirtualize(count: number, threshold = VIRTUALIZE_THRESHOLD): boolean {
  return count > threshold
}

interface VirtualListProps<T> {
  items: T[]
  estimateSize: number
  ariaLabel: string
  getKey: (item: T, index: number) => string | number
  renderItem: (item: T, index: number) => ReactNode
  className?: string
  itemClassName?: string
}

/**
 * 长列表虚拟滚动：仅渲染可视区 + overscan 行，动态测高适配变高卡片。
 * 容器可键盘聚焦滚动；行带 aria-setsize/posinset 告知读屏总数与位置。
 * 加载更多/空态/错误态由调用方在列表外渲染，不受虚拟化影响。
 */
export function VirtualList<T>({ items, estimateSize, ariaLabel, getKey, renderItem, className, itemClassName }: VirtualListProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan: 6,
    getItemKey: index => getKey(items[index], index)
  })

  if (!shouldVirtualize(items.length)) {
    return (
      <ul aria-label={ariaLabel} className={cn('list-none space-y-2', className)}>
        {items.map((item, index) => (
          <li key={getKey(item, index)} aria-setsize={items.length} aria-posinset={index + 1} className={itemClassName}>
            {renderItem(item, index)}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div
      ref={parentRef}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: 虚拟滚动容器需键盘可聚焦以便方向键滚动
      tabIndex={0}
      className={cn('max-h-[480px] overflow-y-auto pr-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal', className)}
    >
      <ul aria-label={ariaLabel} className="relative w-full list-none" style={{ height: `${virtualizer.getTotalSize()}px` }}>
        {virtualizer.getVirtualItems().map(virtualItem => (
          <li
            key={virtualItem.key}
            data-index={virtualItem.index}
            ref={virtualizer.measureElement}
            aria-setsize={items.length}
            aria-posinset={virtualItem.index + 1}
            className={cn('absolute left-0 top-0 w-full pb-2', itemClassName)}
            style={{ transform: `translateY(${virtualItem.start}px)` }}
          >
            {renderItem(items[virtualItem.index], virtualItem.index)}
          </li>
        ))}
      </ul>
    </div>
  )
}
