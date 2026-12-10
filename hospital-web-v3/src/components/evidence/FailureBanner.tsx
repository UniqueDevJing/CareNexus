import type { FailureState } from '../../app/evidence/types'

const COPY: Record<FailureState['kind'], { label: string; tone: string }> = {
  OK: { label: '核验通过', tone: 'ok' },
  DEGRADED: { label: '模型降级 · 仅供人工复核', tone: 'warn' },
  TIMEOUT: { label: '工具超时', tone: 'bad' },
  NO_EVIDENCE: { label: '证据不足 · 需人工确认', tone: 'warn' },
  STALE: { label: '数据可能不是最新 · 正在重连', tone: 'info' }
}

export function FailureBanner({ state, onRetry }: { state: FailureState; onRetry?: () => void }) {
  const copy = COPY[state.kind]
  return (
    <div role="status" className={`failure-banner failure-banner--${copy.tone}`}>
      <span className="failure-icon" aria-hidden="true" />
      <strong>{copy.label}</strong>
      {state.kind === 'DEGRADED' && <span>{state.reason}</span>}
      {state.kind === 'TIMEOUT' && (
        <>
          <span>{state.toolCode} 执行超过 6 秒</span>
          {onRetry && <button type="button" onClick={onRetry}>重试</button>}
        </>
      )}
      {state.kind === 'NO_EVIDENCE' && (
        <span>缺少：{state.missing.join('、') || '已验证候选'}</span>
      )}
    </div>
  )
}
