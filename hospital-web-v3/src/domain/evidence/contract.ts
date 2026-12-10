import { adaptAgentRun } from './adapter'

/** 数据契约自检：不依赖测试框架，可直接被 node/tsx 执行。 */
const results: Array<[string, boolean]> = []
const check = (name: string, pass: boolean) => results.push([name, pass])

check(
  '缺失 canRegister 不被伪装为 false',
  adaptAgentRun({ runId: '1', status: 'SUCCESS' }).canRegister === undefined
)
check(
  'createTime 不冒充 updatedAt',
  adaptAgentRun({ runId: '1', status: 'SUCCESS', createTime: '2026-12-10 10:00:00' }).updatedAt === ''
)
check(
  'confidence 四维缺一即整体为空',
  adaptAgentRun({
    runId: '1', status: 'SUCCESS',
    confidence: { redFlag: true, tool: true, knowledge: true }
  }).confidence === undefined
)
check(
  '四维齐全时原样透出',
  adaptAgentRun({
    runId: '1', status: 'SUCCESS',
    confidence: { redFlag: true, tool: false, knowledge: true, slot: false }
  }).confidence?.tool === false
)
check(
  '服务端 failureKind 保留',
  adaptAgentRun({ runId: '1', status: 'FAILED', failureKind: 'TIMEOUT' }).failureKind === 'TIMEOUT'
)
check(
  '字符串布尔正确归一',
  adaptAgentRun({ runId: '1', status: 'SUCCESS', canRegister: '1' }).canRegister === true
)
check(
  '未知状态归一为 SUCCESS，不伪造 FAILED',
  adaptAgentRun({ runId: '1', status: 'UNEXPECTED' }).status === 'SUCCESS'
)

const failed = results.filter(([, pass]) => !pass)
for (const [name, pass] of results) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`)
console.log(`\nCONTRACT ${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
