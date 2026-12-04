import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { AlertCircle, RotateCcw } from 'lucide-react'

type Props = { children: ReactNode }
type State = { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('工作台渲染失败', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return <div className="boundary-crash" role="alert">
      <AlertCircle size={22} />
      <div>
        <strong>这个页面没有渲染完成</strong>
        <span>{this.state.error.message || '前端出现未预期的错误，已停止渲染以避免展示错误数据。'}</span>
      </div>
      <button type="button" className="button button--quiet" onClick={() => this.setState({ error: null })}><RotateCcw size={15} />重试渲染</button>
    </div>
  }
}
