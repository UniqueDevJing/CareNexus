import { mockRun } from './mockEvidence'
import { deriveFailure } from './failure'
import { normalizeRun } from './normalize'
import { relativeTime, waitingText } from './authenticity'
import { canSee } from './roleScope'
import type { AgentRunDTO } from './types'

const results: Array<[string, boolean]> = []
const check = (name: string, pass: boolean) => results.push([name, pass])

const patient = normalizeRun(mockRun, 'PATIENT')
const clinical = normalizeRun(mockRun, 'CLINICAL')
const ops = normalizeRun(mockRun, 'OPS')

check(
  'PATIENT 视图无工具 detail',
  patient.steps.every(step => step.detail === undefined)
)
check('PATIENT 视图剥离疾病名', !JSON.stringify(patient).includes('溃疡'))
check(
  'CLINICAL 视图有原始结果',
  clinical.steps.some(step => Boolean(step.detail))
)
check(
  'OPS 视图有原始结果',
  ops.steps.some(step => Boolean(step.detail))
)
check(
  '失败步骤在 PATIENT 视图被过滤',
  patient.steps.every(step => step.status !== 'FAILED')
)
check('PATIENT 可见引用且不可见工具 detail', canSee('PATIENT', 'citation') && !canSee('PATIENT', 'toolDetail'))

const degraded: AgentRunDTO = { ...mockRun, degraded: true, canRegister: true }
check('DEGRADED 优先于 canRegister', deriveFailure(degraded).kind === 'DEGRADED')

const timeout: AgentRunDTO = {
  ...mockRun,
  needsConfirmation: false,
  steps: [{ stepIndex: 1, toolCode: 'schedule_query', costMs: 7000, failed: true }]
}
check('工具 6 秒超时判定 TIMEOUT', deriveFailure(timeout).kind === 'TIMEOUT')

const freshNow = Date.parse('2026-12-10T20:30:10+08:00')
const healthy: AgentRunDTO = { ...mockRun, needsConfirmation: false, canRegister: true, steps: [] }
check('全通过时状态 OK', deriveFailure(healthy, freshNow).kind === 'OK')
check('OK 且号源可用才开放预约', normalizeRun(healthy, 'PATIENT', freshNow).canRegister === true)
check('过期只认服务端，不按墙上时钟推断', deriveFailure(healthy, freshNow + 86_400_000).kind === 'OK')
check('NEEDS_CONFIRMATION 时禁用预约', normalizeRun(mockRun, 'PATIENT').canRegister === false)

const now = Date.parse('2026-12-10T22:00:00+08:00')
const old = '2026-12-08 23:20:57'
check('相对时间不输出分钟级巨数', !relativeTime(old, now).includes('42319'))
check('超 24 小时等待给出可催办语义', waitingText(old, now).includes('催办'))

const failed = results.filter(([, pass]) => !pass)
for (const [name, pass] of results) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`)
}
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exit(1)
