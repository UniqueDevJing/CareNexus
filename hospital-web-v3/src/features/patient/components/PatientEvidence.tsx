import { useEffect } from 'react'
import { EvidenceBridge } from '../../shared/EvidenceBridge'
import { useAgentEvidence, useDemoEvidence } from '../../../domain/evidence'
import { AsyncState } from '../../../ui'
import { PRINT_STYLE_ID, printStyles } from '../../../app/evidence'

/** 患者端证据台：只展示 PATIENT 投影，无工具原文、无疾病推断。 */
export function PatientEvidence({
  runId, demo = false
}: {
  runId: string | null
  demo?: boolean
}) {
  const real = useAgentEvidence(runId, 'patient')
  const fallback = useDemoEvidence('patient')
  const evidence = demo ? fallback : real

  useEffect(() => {
    if (document.getElementById(PRINT_STYLE_ID)) return
    const el = document.createElement('style')
    el.id = PRINT_STYLE_ID
    el.textContent = printStyles
    document.head.appendChild(el)
  }, [])

  return (
    <section className="v3-panel" aria-label="我的就医依据">
      <div className="v3-panel__head">
        <h2 className="text-sm font-semibold m-0">我的就医依据</h2>
        <p className="text-xs text-muted mt-1 mb-0">只显示与你直接相关的信息，不含内部判断过程。</p>
      </div>
      <div className="v3-panel__body">
        <AsyncState
          pending={evidence.isPending}
          error={evidence.error}
          empty={!runId && !demo}
          emptyTitle="暂无可展示的依据"
          emptyDescription="完成预问诊后，这里会显示你的症状确认与分诊依据。"
          onRetry={() => void evidence.refetch()}
        >
          <EvidenceBridge view={evidence.data} scope="PATIENT" demo={demo} />
        </AsyncState>
      </div>
    </section>
  )
}
