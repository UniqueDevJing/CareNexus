export type {
  ViewScope,
  StepKind,
  StepStatus,
  EvidenceStep,
  FailureState,
  FactState,
  EvidenceFact,
  ConfidenceBreakdown,
  EvidenceView,
  AgentRunDTO
} from './types'
export { scopeOf } from './types'
export { canSee, sanitizeForPatient } from './roleScope'
export type { ScopeKey } from './roleScope'
export { deriveFailure } from './failure'
export { normalizeRun } from './normalize'
export { useEvidenceStore } from './store'
export { mockRun, mockFacts } from './mockEvidence'
export { relativeTime, waitingText, patientMilestones, actorText, printStyles, PRINT_STYLE_ID } from './authenticity'
export type { Milestone } from './authenticity'
