import type { AgentRunDTO, EvidenceFact } from './types'

/** MVP 静态数据源：字段与后端 agent_run 对齐，零后端改动即可跑通全链路 */
export const mockRun: AgentRunDTO = {
  runId: '1042',
  status: 'SUCCESS',
  needsConfirmation: true,
  canRegister: false,
  departmentName: '消化内科',
  nextAction: 'WAIT_FOR_REVIEW',
  updatedAt: '2026-12-10 20:30:00',
  steps: [
    { stepIndex: 1, toolCode: 'red_flag_check', costMs: 12 },
    {
      stepIndex: 2,
      toolCode: 'department_query',
      inputJson: '{"keyword":"上腹疼 饥饿痛"}',
      outputJson: '{"departments":[{"id":6,"name":"消化内科"}]}',
      costMs: 142
    },
    {
      stepIndex: 3,
      toolCode: 'knowledge_retrieve',
      outputJson: '{"count":1,"segments":["饥饿痛提示十二指肠溃疡可能"]}',
      costMs: 89
    },
    {
      stepIndex: 4,
      toolCode: 'schedule_query',
      outputJson: '{"count":0,"reason":"候选医生无可用余号"}',
      costMs: 206,
      failed: true
    }
  ],
  citations: [
    {
      title: '消化性溃疡分诊要点',
      organization: '院内知识库',
      score: 0.87,
      excerpt: '饥饿痛、进食缓解需结合幽门螺杆菌检测'
    }
  ]
}

export const mockFacts: EvidenceFact[] = [
  { id: 1, label: '起病时间', detail: '约 4 个月前', state: 'CONFIRMED' },
  { id: 2, label: '疼痛规律', detail: '饥饿痛，进食后缓解', state: 'CONFIRMED' },
  { id: 3, label: '阴性排除', detail: '无呕血、无黑便', state: 'CONFIRMED' },
  { id: 4, label: '夜间痛', detail: '患者自述，未核对', state: 'PENDING' }
]
