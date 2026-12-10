import { create } from 'zustand'
import type { AgentRunDTO, EvidenceFact, EvidenceView, ViewScope } from './types'
import { normalizeRun } from './normalize'

type EvidenceState = {
  views: Record<string, EvidenceView>
  raw: Record<string, AgentRunDTO>
  scope: ViewScope
  loadRun: (raw: AgentRunDTO) => void
  setScope: (scope: ViewScope) => void
  setFacts: (runId: string, facts: EvidenceFact[]) => void
  correctFact: (runId: string, factId: number, accepted: boolean) => void
}

export const useEvidenceStore = create<EvidenceState>((set, get) => ({
  views: {},
  raw: {},
  scope: 'CLINICAL',

  loadRun: raw => set(state => ({
    raw: { ...state.raw, [raw.runId]: raw },
    views: { ...state.views, [raw.runId]: normalizeRun(raw, state.scope) }
  })),

  setScope: scope => {
    const { raw, views } = get()
    const next = { ...views }
    Object.values(raw).forEach(run => { next[run.runId] = normalizeRun(run, scope) })
    set({ scope, views: { ...next } })
  },

  setFacts: (runId, facts) => set(state => {
    const view = state.views[runId]
    if (!view) return state
    return { views: { ...state.views, [runId]: { ...view, facts } } }
  }),

  /** 事中干预：修正事实后重新投影，模拟下一步推理消费修正值 */
  correctFact: (runId, factId, accepted) => {
    const view = get().views[runId]
    if (!view) return
    const facts = view.facts.map(fact =>
      fact.id === factId
        ? { ...fact, state: (accepted ? 'CONFIRMED' : 'REJECTED') as EvidenceFact['state'] }
        : fact
    )
    set(state => ({ views: { ...state.views, [runId]: { ...view, facts } } }))
  }
}))
