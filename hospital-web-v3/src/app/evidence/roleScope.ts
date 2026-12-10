import type { ViewScope } from './types'

export type ScopeKey =
  | 'thought'
  | 'toolDetail'
  | 'diseaseInference'
  | 'citation'
  | 'confidence'
  | 'rawStep'

const SCOPE: Record<ViewScope, Record<ScopeKey, boolean>> = {
  PATIENT: {
    thought: false,
    toolDetail: false,
    diseaseInference: false,
    citation: true,
    confidence: true,
    rawStep: false
  },
  CLINICAL: {
    thought: true,
    toolDetail: true,
    diseaseInference: true,
    citation: true,
    confidence: true,
    rawStep: true
  },
  OPS: {
    thought: true,
    toolDetail: true,
    diseaseInference: false,
    citation: true,
    confidence: true,
    rawStep: true
  }
}

export const canSee = (scope: ViewScope, key: ScopeKey): boolean => SCOPE[scope][key]

/** 患者端兜底：即使上游误传疾病名，也在此处剥离 */
const DISEASE_PATTERN = /(癌|肿瘤|溃疡|炎症|综合征|Hp阳性)/g

export function sanitizeForPatient(text: string): string {
  return text.replace(DISEASE_PATTERN, '相关疾病')
}
