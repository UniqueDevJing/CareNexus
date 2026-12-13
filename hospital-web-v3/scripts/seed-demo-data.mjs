/**
 * 本地演示数据：全部通过真实 API 走完患者主流程，不直插数据库。
 * 目标只有两个：给医生端一条可接诊的病案，给复核台一条红旗病案。
 * 后端重启后 H2 会清空，重新执行本脚本即可。
 *
 * 加 --bulk 会额外注册 6 个演示患者并各跑一次真实分诊：
 * 只有 1 行数据的表格看起来像加载失败，不像门诊工作站。
 *
 * 前置：后端需以 HOSPITAL_DEMO_MODE=true 启动，否则模拟充值会被 403 拒绝（lenient 跳过）。
 */
const BASE = process.env.CX_API ?? 'http://127.0.0.1:18093/v2/api'

/**
 * 演示账号口令。这不算凭据：账号只存在于本机 H2 内存库，README 里公开写着，
 * 后端每次重启都会重建。留环境变量入口只是方便在别人机器上演示时换掉默认值。
 */
const SEED_PASSWORD = process.env.CX_SEED_PASSWORD ?? '123456' // NOSONAR
const DEMO_PASSWORD = process.env.CX_DEMO_PASSWORD ?? 'demo12345' // NOSONAR

function client() {
  let cookie = ''
  return async function call(path, { method = 'GET', body } = {}) {
    const init = { method, headers: { Accept: 'application/json' }, redirect: 'manual' }
    if (cookie) init.headers.Cookie = cookie
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(body)
    }
    // path 在这里全是本文件写死的字面量，没有一处来自外部输入；
    // BASE 只从环境变量读，指向本机后端。
    const res = await fetch(`${BASE}${path}`, init) // NOSONAR
    const setCookie = res.headers.getSetCookie?.() ?? []
    if (setCookie.length) cookie = setCookie.map(c => c.split(';')[0]).join('; ')
    const raw = await res.text()
    let json
    try { json = JSON.parse(raw) } catch { json = { raw: raw.slice(0, 200) } }
    if (json.code !== undefined && json.code !== 200) throw new Error(`${path} -> ${json.code} ${json.msg ?? ''}`)
    return json.data ?? json
  }
}

const lenient = async (label, fn) => {
  try { const v = await fn(); console.log(`  ${label} ok`); return v }
  // 造数脚本的日志只打在本人终端上，不进任何日志管道
  catch (cause) { console.log(`  ${label} 跳过：${cause.message}`); return undefined } // NOSONAR
}

// 已有进行中的挂号就跳过：脚本每跑一次都多出一份同一天同一时段的挂号，
// 医生候诊队列里就会出现两个一模一样的病人。
async function hasOpenRegistration(call) {
  try {
    const list = await call('/patient/registrations')
    const arr = Array.isArray(list) ? list : []
    return arr.some(item => ['PAID', 'AWAITING_PAYMENT'].includes(String(item.status)))
  } catch { return false }
}

async function normalCase() {
  console.log('· 张小明：普通门诊全流程')
  const call = client()
  await call('/auth/login', { method: 'POST', body: { username: 'patient', password: SEED_PASSWORD } })
  if (await hasOpenRegistration(call)) { console.log('  已有进行中的挂号，跳过'); return }
  const session = await call('/patient/session?forceNew=true', { method: 'POST' })
  const suggestion = await call('/patient/triage', {
    method: 'POST',
    body: {
      sessionId: session.sessionId,
      complaint: '咳嗽 3 周，主要是夜间干咳，遇冷空气加重，基本没有痰，有过敏性鼻炎史。没有发热，没有呼吸困难，没有胸痛。既往体健，不吸烟。'
    }
  })
  const suggestionId = suggestion.suggestion_id ?? suggestion.id
  // 造数脚本的日志只打在本人终端上，不进任何日志管道 // NOSONAR
  console.log(`  分诊：${suggestion.department_name} / ${suggestion.doctor_name} / 红旗=${suggestion.red_flag}`) // NOSONAR

  const slots = await call(`/patient/available-slots?suggestionId=${suggestionId}`)
  const scheduleId = Array.isArray(slots) ? slots[0]?.id : undefined
  const reg = await call(`/patient/register?suggestionId=${suggestionId}${scheduleId ? `&scheduleId=${scheduleId}` : ''}`, { method: 'POST' })
  console.log(`  挂号：#${reg.registration_id} ${reg.department_id}科 医生${reg.doctor_id}`) // NOSONAR

  await lenient('充值', () => call('/patient/payment/recharge', { method: 'POST', body: { amount: 500 } }))
  await lenient('缴费', () => call('/patient/payment/pay', { method: 'POST', body: { billId: reg.bill_id, channel: 'BALANCE' } }))
}

async function redFlagCase() {
  console.log('· 惠民演示：红旗病案（进复核台）')
  const call = client()
  await call('/auth/login', { method: 'POST', body: { username: 'huimin', password: SEED_PASSWORD } })
  if (await hasOpenRegistration(call)) { console.log('  已有进行中的挂号，跳过'); return }
  const session = await call('/patient/session?forceNew=true', { method: 'POST' })
  const suggestion = await call('/patient/triage', {
    method: 'POST',
    body: {
      sessionId: session.sessionId,
      complaint: '胸痛 30 分钟，压榨样，大汗淋漓，有濒死感，呼吸困难，说话费力，含服硝酸甘油不缓解。没有发热。既往高血压 5 年。'
    }
  })
  console.log(`  分诊：${suggestion.department_name} / 红旗=${suggestion.red_flag} / 紧迫度=${suggestion.urgency_level}`) // NOSONAR
}

await normalCase()
await redFlagCase()

/* ---------------------------------------------------------------- 批量造数 */
// 病人名字与主诉都按真实门诊分布写：呼吸科为主，夹杂消化/神经/内分泌/儿科。
// 每次分诊都真的调模型，所以这里不做并发，避免把 429 当成"造数成功"。
const BULK = [
  { user: 'demo01', name: '王大力', complaint: '咳嗽咳痰两周，晨起黄痰，吸烟 20 年，没有发热，没有咯血，稍微活动就气短。' },
  { user: 'demo02', name: '李婷婷', complaint: '咽痛三天，吞咽时明显，伴鼻塞流黄涕，没有发热，没有呼吸困难。' },
  { user: 'demo03', name: '陈果果', complaint: '孩子反复喘息三天，夜间加重，有过敏性鼻炎，没有发热，精神还可以。' },
  { user: 'demo04', name: '赵国庆', complaint: '反酸烧心两个月，饭后明显，偶尔夜间被酸水呛醒，没有呕血黑便。' },
  { user: 'demo05', name: '周雅琴', complaint: '头痛一周，多为下午出现，伴睡眠差，没有呕吐，没有肢体无力。' },
  { user: 'demo06', name: '孙志强', complaint: '多饮多尿三个月，体重下降 6 斤，没有恶心呕吐，没有意识改变。' },
  // 下面四个故意都落在呼吸内科：演示医生账号是呼吸内科王慧，
  // 只有落在她名下的挂号才会出现在候诊队列里，一行队列看不出这是门诊工作站。
  { user: 'demo07', name: '刘桂芳', complaint: '反复哮喘发作一个月，夜间明显，用沙丁胺醇能缓解，没有发热，没有咳血。' },
  { user: 'demo08', name: '马振华', complaint: '慢阻肺老病人，这两天咳嗽加重、痰变黄、活动后气短明显，没有发热，没有胸痛。' },
  { user: 'demo09', name: '许文静', complaint: '感冒后咳嗽两周不好，干咳为主，说话多了就咳，没有发热，没有呼吸困难。' },
  { user: 'demo10', name: '郭建平', complaint: '肺炎出院两周复查，偶有咳嗽，没有发热，没有胸痛，想问是否需要复查胸片。' }
]

async function bulkCases() {
  for (const item of BULK) {
    console.log(`· ${item.name}（${item.user}）`)
    const call = client()
    const fresh = await lenient(' 注册患者', () => call('/auth/register', {
      method: 'POST',
      body: { username: item.user, password: DEMO_PASSWORD, name: item.name }
    }))
    // 脚本要可重复执行：账号已存在就整条跳过，否则每跑一次就多一份重复挂号
    if (fresh === undefined) { console.log('  已存在，跳过'); continue }
    const ok = await lenient(' 登录', () => call('/auth/login', { method: 'POST', body: { username: item.user, password: DEMO_PASSWORD } }))
    if (!ok) continue
    const session = await lenient(' 建会话', () => call('/patient/session?forceNew=true', { method: 'POST' }))
    if (!session) continue
    const suggestion = await lenient(' 分诊', () => call('/patient/triage', {
      method: 'POST',
      body: { sessionId: session.sessionId, complaint: item.complaint }
    }))
    if (!suggestion || suggestion.red_flag === 1) continue
    const suggestionId = suggestion.suggestion_id ?? suggestion.id
    const slots = await lenient(' 查号源', () => call(`/patient/available-slots?suggestionId=${suggestionId}`))
    const scheduleId = Array.isArray(slots) ? slots[0]?.id : undefined
    if (scheduleId === undefined) continue
    const reg = await lenient(' 挂号', () => call(`/patient/register?suggestionId=${suggestionId}&scheduleId=${scheduleId}`, { method: 'POST' }))
    if (!reg) continue
    // 新注册患者余额为 0：先充值再缴挂号费，否则挂号停在 AWAITING_PAYMENT，
    // 医生候诊队列里会出现一排"待缴费"，那不是医生该处理的队列。
    await lenient(' 充值', () => call('/patient/payment/recharge', { method: 'POST', body: { amount: 500 } }))
    await lenient(' 缴费', () => call('/patient/payment/pay', { method: 'POST', body: { billId: reg.bill_id, channel: 'BALANCE' } }))
    console.log(`  → ${suggestion.department_name ?? ''} 挂号 #${reg.registration_id ?? '?'}`)
  }
}

if (process.argv.includes('--bulk')) await bulkCases()

console.log('SEED_DONE')
