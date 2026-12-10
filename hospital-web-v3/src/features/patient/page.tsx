import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { asObject, asRows, asText, type Row } from '../../lib/types'
import { StatusHero } from './components/StatusHero'
import { PatientEvidence } from './components/PatientEvidence'
import { useDemoMode } from '../../domain/evidence'

/** 患者端 v3：Status Hero + 证据台插入位 + 关怀大字模式。 */
export function PatientV3() {
  const demo = useDemoMode()
  const episode = useQuery({
    queryKey: ['patient-episode', 'v3'],
    queryFn: () => api.get<unknown>('/patient/episode/current')
  })

  const data = asObject(episode.data)
  const events = asRows(data.events)
  const latest = events[events.length - 1] ?? null
  const stage = asText(latest?.code ?? data.stage, 'collecting')
  const updatedAt = latest
    ? asText(latest.at ?? latest.create_time, '')
    : asText(data.updatedAt, '')

  useEffect(() => {
    const saved = localStorage.getItem('carenexus_care')
    document.documentElement.dataset.care = saved === 'large' ? 'large' : 'normal'
  }, [])

  const toggleCare = () => {
    const next = document.documentElement.dataset.care === 'large' ? 'normal' : 'large'
    document.documentElement.dataset.care = next
    localStorage.setItem('carenexus_care', next)
  }

  const runId = asText(data.agentRunId ?? data.run_id, '')

  return (
    <div className="max-w-[1100px] mx-auto flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 v3-no-print">
        <h1 className="text-xl font-semibold m-0">我的就医进展</h1>
        <button
          type="button"
          onClick={toggleCare}
          className="rounded-sm border border-line bg-surface px-3 py-1.5 text-xs text-muted hover:border-line-strong"
          aria-label="切换关怀大字模式"
        >
          大字模式
        </button>
      </div>
      <StatusHero stage={stage} updatedAt={updatedAt} />
      <PatientEvidence runId={runId || null} demo={demo} />
    </div>
  )
}
