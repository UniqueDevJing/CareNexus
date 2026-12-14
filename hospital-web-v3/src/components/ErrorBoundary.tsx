import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { AlertCircle, RotateCcw } from 'lucide-react'

type Props = { children: ReactNode }
type State = { error: Error | null }

const CHUNK_RELOAD_KEY = 'carenexus_chunk_reload_at'

function isChunkLoadError(error: Error | null) {
  const msg = error?.message || ''
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(msg)
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('工作台渲染失败', error, info.componentStack)
    if (isChunkLoadError(error)) {
      try {
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0)
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
          window.location.reload()
        }
      } catch {
        // Ignore storage errors
      }
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    const chunkErr = isChunkLoadError(this.state.error)
    return (
      <div
        role="alert"
        className="m-4 flex items-start gap-3 rounded-md border border-critical-line bg-critical-wash p-4 text-ink"
      >
        <AlertCircle size={20} className="mt-0.5 shrink-0 text-critical" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <strong className="block text-sm font-semibold">
            {chunkErr ? '检测到新版本发布，需要刷新页面' : '这个页面没有渲染完成'}
          </strong>
          <span className="block break-words text-xs leading-relaxed text-ink-secondary">
            {this.state.error.message || '前端出现未预期的错误，已停止渲染以避免展示错误数据。'}
          </span>
        </div>
        <button
          type="button"
          className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
          onClick={() => (chunkErr ? window.location.reload() : this.setState({ error: null }))}
        >
          <RotateCcw size={14} aria-hidden="true" />
          {chunkErr ? '刷新加载新版' : '重试渲染'}
        </button>
      </div>
    )
  }
}
