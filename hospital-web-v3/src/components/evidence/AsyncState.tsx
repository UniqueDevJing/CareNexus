type AsyncStateKind = 'loading' | 'empty' | 'error' | 'success'

export function AsyncState({
  state,
  emptyText,
  onRetry
}: {
  state: AsyncStateKind
  emptyText?: string
  onRetry?: () => void
}) {
  if (state === 'loading') {
    return (
      <div className="skeleton-stack" aria-busy="true">
        {[92, 74, 58].map(width => <i style={{ width: `${width}%` }} key={width} />)}
      </div>
    )
  }
  if (state === 'empty') {
    return (
      <div className="empty-state">
        <span className="empty-icon" aria-hidden="true" />
        <p>{emptyText ?? '暂无记录'}</p>
      </div>
    )
  }
  if (state === 'error') {
    return (
      <div role="alert" className="error-state">
        <p>暂时无法加载，请重试</p>
        {onRetry && <button type="button" onClick={onRetry}>重试</button>}
      </div>
    )
  }
  return null
}
