import { AlertTriangle, FileText, Inbox } from 'lucide-react'
import { asRows, asText, type Row } from '../../../lib/types'
import { EvidenceBridge } from '../../shared/EvidenceBridge'
import { useAgentEvidence, useDemoEvidence } from '../../../domain/evidence'
import { runIdOf } from '../hooks/useDoctorData'
import { AsyncState } from '../../../ui'

type Props = { selected: Row | null; role: 'doctor'; demo?: boolean }

export function EvidenceRail({ selected, demo = false }: Props) {
  const runId = runIdOf(selected)
  const real = useAgentEvidence(runId, 'doctor')
  const fallback = useDemoEvidence('doctor')
  const evidence = demo ? fallback : real
  const view = evidence.data

  const facts = asRows(selected?.facts).map((f, i) => ({
    id: asNumberSafe(f.id, i + 1),
    label: asText(f.label, `事实 ${i + 1}`),
    detail: asText(f.detail, ''),
    state: normalizeFactState(f.state)
  }))

  const allergy = asText(selected?.allergic_history, '').trim()

  return (
    <section className="v3-panel v3-col-evidence" aria-label="患者全息证据链">
      <div className="v3-panel__head flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold m-0">患者全息证据链</h2>
        <span className="text-[11px] text-subtle">辅助决策 · 不替代诊断</span>
      </div>
      <div className="v3-panel__body v3-scroll" style={{ maxHeight: 'min(72vh, 780px)' }}>
        {allergy && (
          <div role="alert" className="flex gap-2 p-3 rounded-sm bg-danger-soft text-danger text-xs mb-3">
            <AlertTriangle size={16} className="shrink-0" aria-hidden />
            <div className="min-w-0 v3-wrap">
              <strong className="block">过敏史高危警示</strong>
              <span>{allergy}</span>
            </div>
          </div>
        )}

        {asText(selected?.past_history, '').trim() && (
          <div className="mb-3">
            <span className="text-xs font-medium text-subtle">既往病史</span>
            <p className="text-sm mt-1 p-2.5 rounded-sm bg-surface-sunk border border-line v3-wrap">
              {asText(selected?.past_history)}
            </p>
          </div>
        )}

        <AsyncState
          pending={evidence.isPending}
          error={evidence.error}
          empty={!runId && !demo}
          emptyTitle="本次接诊暂无 Agent 运行记录"
          emptyDescription="证据会在预问诊完成后自动出现；也可加 ?demo=1 查看内置样例。"
          onRetry={() => void evidence.refetch()}
        >
          <EvidenceBridge view={view} scope="CLINICAL" demo={demo} />
          {facts.length > 0 && (
            <div className="mt-4">
              <span className="text-xs font-medium text-subtle">预问诊结构化事实 ({facts.length})</span>
              <div className="mt-1.5 flex flex-col gap-1.5">
                {facts.map(f => (
                  <div key={f.id} className="rounded-sm border border-line bg-surface-sunk p-2.5 text-xs min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="font-semibold">{f.label}</strong>
                      <span className={`v3-pill ${f.state === 'CONFIRMED' ? 'v3-pill--positive' : 'v3-pill--warning'}`}>
                        <i aria-hidden />
                        {f.state === 'CONFIRMED' ? '已确认' : f.state === 'REJECTED' ? '已排除' : '待确认'}
                      </span>
                    </div>
                    <p className="mt-1 text-muted v3-wrap">{f.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </AsyncState>

        {selected && asText(selected.reason, '').trim() && (
          <div className="mt-4">
            <span className="text-xs font-medium text-subtle">智能分诊依据</span>
            <p className="text-xs mt-1 leading-relaxed p-2.5 rounded-sm bg-surface-sunk border border-line v3-wrap">
              {asText(selected.reason)}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function asNumberSafe(v: unknown, fallback: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function normalizeFactState(v: unknown): 'CONFIRMED' | 'PENDING' | 'REJECTED' {
  const s = String(v ?? '')
  if (s === 'CONFIRMED' || s === 'CLINICIAN_APPROVED' || s === 'CONFIRMED_BY_PATIENT') return 'CONFIRMED'
  if (s === 'REJECTED') return 'REJECTED'
  return 'PENDING'
}
