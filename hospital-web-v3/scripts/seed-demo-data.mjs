/**
 * 本地演示数据：全部通过真实 API 走完患者主流程，不直插数据库。
 * 目标只有两个：给医生端一条可接诊的病案，给复核台一条红旗病案。
 * 后端重启后 H2 会清空，重新执行本脚本即可。
 */
const BASE = process.env.CX_API ?? 'http://127.0.0.1:18093/v2/api'

function client() {
  let cookie = ''
  return async function call(path, { method = 'GET', body } = {}) {
    const init = { method, headers: { Accept: 'application/json' }, redirect: 'manual' }
    if (cookie) init.headers.Cookie = cookie
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(body)
    }
    const res = await fetch(`${BASE}${path}`, init)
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
  catch (cause) { console.log(`  ${label} 跳过：${cause.message}`); return undefined }
}

async function normalCase() {
  console.log('· 张小明：普通门诊全流程')
  const call = client()
  await call('/auth/login', { method: 'POST', body: { username: 'patient', password: '123456' } })
  const session = await call('/patient/session?forceNew=true', { method: 'POST' })
  const suggestion = await call('/patient/triage', {
    method: 'POST',
    body: {
      sessionId: session.sessionId,
      complaint: '咳嗽 3 周，主要是夜间干咳，遇冷空气加重，基本没有痰，有过敏性鼻炎史。没有发热，没有呼吸困难，没有胸痛。既往体健，不吸烟。'
    }
  })
  const suggestionId = suggestion.suggestion_id ?? suggestion.id
  console.log(`  分诊：${suggestion.department_name} / ${suggestion.doctor_name} / 红旗=${suggestion.red_flag}`)

  const slots = await call(`/patient/available-slots?suggestionId=${suggestionId}`)
  const scheduleId = Array.isArray(slots) ? slots[0]?.id : undefined
  const reg = await call(`/patient/register?suggestionId=${suggestionId}${scheduleId ? `&scheduleId=${scheduleId}` : ''}`, { method: 'POST' })
  console.log(`  挂号：#${reg.registration_id} ${reg.department_id}科 医生${reg.doctor_id}`)

  await lenient('充值', () => call('/patient/payment/recharge', { method: 'POST', body: { amount: 500 } }))
  await lenient('缴费', () => call('/patient/payment/pay', { method: 'POST', body: { billId: reg.bill_id, channel: 'BALANCE' } }))
}

async function redFlagCase() {
  console.log('· 惠民演示：红旗病案（进复核台）')
  const call = client()
  await call('/auth/login', { method: 'POST', body: { username: 'huimin', password: '123456' } })
  const session = await call('/patient/session?forceNew=true', { method: 'POST' })
  const suggestion = await call('/patient/triage', {
    method: 'POST',
    body: {
      sessionId: session.sessionId,
      complaint: '胸痛 30 分钟，压榨样，大汗淋漓，有濒死感，呼吸困难，说话费力，含服硝酸甘油不缓解。没有发热。既往高血压 5 年。'
    }
  })
  console.log(`  分诊：${suggestion.department_name} / 红旗=${suggestion.red_flag} / 紧迫度=${suggestion.urgency_level}`)
}

await normalCase()
await redFlagCase()
console.log('SEED_DONE')
