import { describe, expect, it } from 'vitest'
import { adaptAgentRun } from '../../domain/evidence/adapter'
import { normalizeRun } from './normalize'
import { canSee, sanitizeForPatient } from './roleScope'

describe('evidence projection and adapter', () => {
  it('strips disease terms and failed tool steps for PATIENT scope', () => {
    const dto = adaptAgentRun({
      runId: '101',
      status: 'SUCCESS',
      departmentName: '消化内科',
      nextAction: '建议排查胃溃疡与炎症',
      updatedAt: '2026-12-30T10:00:00Z',
      canRegister: false,
      confidence: { redFlag: true, tool: true, knowledge: true, slot: false },
      steps: [
        {
          stepIndex: 1,
          toolCode: 'knowledge_retrieve',
          inputJson: '{"q":"上腹痛"}',
          outputJson: '[{"title":"胃溃疡指南"}]',
          costMs: 120,
          failed: false,
        },
        {
          stepIndex: 2,
          toolCode: 'schedule_query',
          inputJson: '{"dept":"消化内科"}',
          costMs: 80,
          failed: true,
        },
      ],
      citations: [
        {
          title: '消化性溃疡诊疗指南',
          organization: '示例医院',
          sectionRef: '2.1',
          score: 0.92,
          excerpt: '关注Hp阳性与肿瘤风险',
        },
      ],
    })

    const view = normalizeRun(dto, 'PATIENT', Date.parse('2026-12-30T10:01:00Z'))
    expect(view.steps).toHaveLength(1)
    expect(view.steps[0].detail).toBeUndefined()
    expect(view.canRegister).toBe(false)
    expect(view.citations?.[0].title).not.toContain('溃疡')
    expect(view.citations?.[0].excerpt).not.toContain('Hp阳性')
    expect(view.citations?.[0].excerpt).not.toContain('肿瘤')
    expect(canSee('PATIENT', 'toolDetail')).toBe(false)
    expect(canSee('CLINICAL', 'toolDetail')).toBe(true)
    expect(sanitizeForPatient('排查综合征与癌风险')).toBe('排查相关疾病与相关疾病风险')
  })

  it('never substitutes createTime for updatedAt and drops incomplete confidence', () => {
    const dto = adaptAgentRun({
      runId: '102',
      status: 'SUCCESS',
      createTime: '2026-12-30T10:00:00Z',
      confidence: { redFlag: true, tool: true },
      steps: [],
    })

    expect(dto.updatedAt).toBe('')
    expect(dto.confidence).toBeUndefined()
  })

  it('retains tool detail for CLINICAL scope and preserves canRegister when OK', () => {
    const now = Date.parse('2026-12-30T10:01:00Z')
    const dto = adaptAgentRun({
      runId: '103',
      status: 'SUCCESS',
      updatedAt: '2026-12-30T10:00:30Z',
      canRegister: true,
      confidence: { redFlag: true, tool: true, knowledge: true, slot: true },
      steps: [
        {
          stepIndex: 1,
          toolCode: 'department_query',
          outputJson: '{"dept":"呼吸内科"}',
          costMs: 45,
          failed: false,
        },
      ],
    })

    const view = normalizeRun(dto, 'CLINICAL', now)
    expect(view.canRegister).toBe(true)
    expect(view.steps[0].detail).toBe('{"dept":"呼吸内科"}')
  })
})
