import { test, expect } from '@playwright/test'

const base = process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus'
const roles = [
  ['patient', '/patient/case', '当前就医事件'],
  ['frontdesk', '/frontdesk/requests', '预约队列'],
  ['nurse', '/triage/inbox', '复核队列'],
  ['doctor', '/doctor/queue', '接诊队列'],
  ['clinical', '/clinical/rules', '风险规则'],
  ['ops', '/ops/overview', '运行概览']
] as const

async function openLogin(page: import('@playwright/test').Page) {
  await page.goto(`${base}/login`)
  await page.context().clearCookies()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
}

async function login(page: import('@playwright/test').Page, username = 'patient') {
  await openLogin(page)
  await page.getByLabel('账号').fill(username)
  await page.getByLabel('密码').fill('123456')
  const loginResponse = page.waitForResponse(response => response.url().includes('/v2/api/auth/login') && response.request().method() === 'POST')
  await page.getByRole('button', { name: /登录/ }).click()
  await expect((await loginResponse).status()).toBe(200)
}

async function apiRequest(page: import('@playwright/test').Page, path: string, method = 'GET', body?: unknown) {
  return page.evaluate(async ({ path, method, body }) => {
    const response = await fetch(`/v2/api${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const text = await response.text()
    let parsed: unknown = null
    try { parsed = JSON.parse(text) } catch { parsed = text }
    return { status: response.status, body: parsed as { code?: number; msg?: string; data?: any } }
  }, { path, method, body })
}

test('all role workspaces load through the real backend session', async ({ page, context }) => {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
  page.on('pageerror', error => pageErrors.push(error.message))

  for (const [username, path, heading] of roles) {
    await login(page, username)
    await expect(page).toHaveURL(new RegExp(`${path.replaceAll('/', '\\/')}$`))
    await expect(page.locator('h1', { hasText: heading })).toBeVisible()
    if (username !== 'patient') await expect(page.getByText('门诊导诊', { exact: true })).toHaveCount(0)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    expect(overflow, `${username} workspace has horizontal overflow`).toBe(false)
    if (username === 'patient') await page.screenshot({ path: 'output/frontend-rebuild-patient.png', fullPage: true })
    if (username === 'ops') await page.screenshot({ path: 'output/frontend-rebuild-ops.png', fullPage: true })
  }
  expect(pageErrors).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('patient case sends a real SSE chat request and renders the reply', async ({ page }) => {
  await login(page)
  await expect(page).toHaveURL(/\/patient\/case$/)
  const composer = page.locator('.composer-box textarea')
  await composer.fill('我从昨晚开始胸闷，活动后更明显')
  await page.getByRole('button', { name: /^发送/ }).click()
  await expect(page.locator('.chat-line--user').last()).toContainText('我从昨晚开始胸闷')
  await expect(page.locator('.chat-line--assistant').last().locator('.chat-bubble')).not.toContainText('正在整理', { timeout: 30000 })
})

test('history polling does not replace a patient message while SSE is still open', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'The controlled long-stream regression runs once on desktop.')
  let historyRequests = 0
  page.on('request', request => {
    if (request.url().includes('/v2/api/patient/session/history')) historyRequests++
  })
  await login(page)
  await expect(page).toHaveURL(/\/patient\/case$/)
  await expect.poll(() => historyRequests).toBeGreaterThan(0)
  const requestsBeforeSend = historyRequests
  await page.route('**/v2/api/patient/chat', async route => {
    await new Promise(resolve => setTimeout(resolve, 10000))
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: 已记录。\n\ndata: [DONE]\n\n' })
  })
  const composer = page.locator('.composer-box textarea')
  await composer.fill('我已经描述的症状不能被历史刷新清除')
  await page.getByRole('button', { name: /^发送/ }).click()
  await expect(page.locator('.chat-line--user').last()).toContainText('不能被历史刷新清除')
  await expect(page.locator('.assistant-pending')).toBeVisible()
  await page.waitForTimeout(8500)
  expect(historyRequests).toBe(requestsBeforeSend)
  await expect(page.locator('.chat-line--user').last()).toContainText('不能被历史刷新清除')
  await expect(page.locator('.assistant-pending')).toBeVisible()
})

test('starting a new consultation creates a fresh server session', async ({ page }) => {
  await login(page)
  await expect(page).toHaveURL(/\/patient\/case$/)
  const before = await apiRequest(page, '/patient/session/current')
  const beforeSessionId = Number(before.body.data?.session_id || before.body.data?.sessionId || 0)
  const sessionResponse = page.waitForResponse(response => response.url().includes('/v2/api/patient/session?forceNew=true') && response.request().method() === 'POST')
  await page.getByRole('button', { name: '开始新咨询', exact: true }).click()
  expect((await sessionResponse).status()).toBe(200)
  await expect(page.locator('.thread-count')).toHaveText('0 条记录')
  const after = await apiRequest(page, '/patient/session/current')
  const afterSessionId = Number(after.body.data?.session_id || after.body.data?.sessionId || 0)
  expect(afterSessionId).toBeGreaterThan(beforeSessionId)
  const episodeId = Number(after.body.data?.episode_id || after.body.data?.episodeId || 0)
  const facts = await apiRequest(page, `/patient/episode/facts?episodeId=${episodeId}`)
  expect(facts.status).toBe(200)
  expect(facts.body.data).toEqual([])
})

test('patient workspace remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  await expect(page).toHaveURL(/\/patient\/case$/)
  await expect(page.getByRole('heading', { name: '当前就医事件' })).toBeVisible()
  const sideHeadings = await page.locator('.patient-side-stack > .panel h2').allTextContents()
  expect(sideHeadings).toEqual(['待确认信息', '生成分诊与挂号建议'])
  const metrics = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth + 1, width: document.documentElement.scrollWidth }))
  expect(metrics.overflow, `narrow viewport overflow: ${metrics.width}px`).toBe(false)
})

test('patient fact ledger labels symptom and time facts separately', async ({ page }) => {
  await page.route('**/v2/api/patient/episode/facts*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ code: 200, data: [
      { id: 901, fact_key: 'primary_symptom', fact_value: '失眠', status: 'EXTRACTED' },
      { id: 902, fact_key: 'duration', fact_value: '持续', status: 'EXTRACTED' }
    ] })
  }))
  await login(page)
  await expect(page.getByRole('heading', { name: '待确认信息', exact: true })).toBeVisible()
  await expect(page.getByText('主要症状', { exact: true })).toBeVisible()
  await expect(page.getByText('持续时长', { exact: true })).toBeVisible()
  await expect(page.getByText('仍在发生（具体时长未说明）', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '确认主要症状', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '确认持续时长', exact: true })).toBeVisible()
})

test('patient progress exposes expandable records and clinical orders from real APIs', async ({ page }) => {
  await login(page)
  await page.goto(`${base}/patient/progress`)
  await expect(page).toHaveURL(/\/patient\/progress$/)
  await expect(page.getByRole('heading', { name: '就医进展', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '电子病历', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '检查与处方', exact: true })).toBeVisible()
  const records = page.locator('.record-card')
  if (await records.count()) {
    await records.first().getByRole('button').click()
    await expect(records.first().getByText('收起详情', { exact: true })).toBeVisible()
    await expect(records.first().locator('.record-detail-grid')).toBeVisible()
  } else {
    await expect(page.getByText('还没有电子病历', { exact: true })).toBeVisible()
  }
  await expect(page.locator('.records-grid .query-state--error')).toHaveCount(0)
})

test('queue workspaces keep actions inside each role boundary', async ({ page, context }) => {
  const queueRoles = [
    { username: 'frontdesk', path: '/frontdesk/requests', allowed: '取消预约', forbidden: ['确认分流', '转人工医生', '完成接诊'] },
    { username: 'nurse', path: '/triage/inbox', allowed: '确认分流', forbidden: ['取消预约', '完成接诊'] },
    { username: 'doctor', path: '/doctor/queue', allowed: '完成接诊', forbidden: ['取消预约', '确认分流', '转人工医生'] }
  ] as const

  for (const role of queueRoles) {
    await login(page, role.username)
    await expect(page).toHaveURL(new RegExp(`${role.path.replaceAll('/', '\\/')}$`))
    const queueItem = page.locator('.queue-item').first()
    if (await queueItem.count()) {
      await queueItem.click()
      await expect(page.locator('.detail-content')).toBeVisible()
      await expect(page.getByRole('button', { name: role.allowed, exact: true })).toBeVisible()
      for (const forbiddenAction of role.forbidden) await expect(page.getByRole('button', { name: forbiddenAction, exact: true })).toHaveCount(0)
    }
  }
})

test('role route guard blocks a patient from entering a clinician workspace', async ({ page }) => {
  await login(page)
  await expect(page).toHaveURL(/\/patient\/case$/)
  await page.goto(`${base}/doctor/queue`)
  await expect(page).toHaveURL(/\/patient\/case$/)
  await expect(page.locator('h1', { hasText: '当前就医事件' })).toBeVisible()
})

test('patient error states expose recovery controls without replacing real data', async ({ page }) => {
  await page.route('**/v2/api/patient/episode/facts*', route => route.fulfill({
    status: 500,
    contentType: 'application/json',
    body: JSON.stringify({ code: 500, msg: '模拟事实读取失败' })
  }))
  await login(page)
  await expect(page).toHaveURL(/\/patient\/case$/)
  await expect(page.getByRole('alert').filter({ hasText: '数据暂时无法读取' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重试', exact: true })).toBeVisible()

  await page.unroute('**/v2/api/patient/episode/facts*')
  await page.route('**/v2/api/patient/chat', route => route.abort('failed'))
  await page.locator('.composer-box textarea').fill('我从昨天开始咳嗽')
  await page.getByRole('button', { name: /^发送/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: '这次消息没有完成发送' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重新发送', exact: true })).toBeVisible()
})

test('governance and operations keep separate information models', async ({ page, context }) => {
  await login(page, 'clinical')
  await expect(page).toHaveURL(/\/clinical\/rules$/)
  await expect(page.getByRole('heading', { name: '红旗规则', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '服务健康', exact: true })).toHaveCount(0)
  await page.goto(`${base}/clinical/evidence`)
  await expect(page.getByRole('heading', { name: '来源登记与临床链路', exact: true })).toBeVisible()
  const reviewButton = page.getByRole('button', { name: '审核通过', exact: true }).first()
  if (await reviewButton.count()) {
    await reviewButton.click()
    await expect(page.getByRole('button', { name: '确认审核通过', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '取消', exact: true }).click()
  }

  await login(page, 'ops')
  await expect(page).toHaveURL(/\/ops\/overview$/)
  await expect(page.getByRole('heading', { name: '服务健康', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '红旗规则', exact: true })).toHaveCount(0)
  await page.goto(`${base}/ops/runs`)
  await expect(page.getByRole('heading', { name: 'Agent 执行时间线', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '工具调用状态', exact: true })).toBeVisible()
  await page.goto(`${base}/ops/audit`)
  await expect(page.locator('h1', { hasText: '操作审计' })).toBeVisible()
  await page.goto(`${base}/ops/access`)
  await expect(page.locator('h1', { hasText: '访问边界' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '账号与访问边界', exact: true })).toBeVisible()
})

test('all role workspaces remain usable across the responsive width matrix', async ({ browser }) => {
  const widths = [1440, 1024, 768, 390]
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 900 } })
    const page = await context.newPage()
    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    page.on('pageerror', error => pageErrors.push(error.message))
    page.on('response', response => { if (response.status() === 401) consoleErrors.push(`HTTP 401 ${response.url()}`) })

    for (const [username, path, heading] of roles) {
      await login(page, username)
      await expect(page).toHaveURL(new RegExp(`${path.replaceAll('/', '\\/')}$`))
      await expect(page.locator('h1', { hasText: heading })).toBeVisible()
      const metrics = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth
        const interactive = [...document.querySelectorAll<HTMLElement>('button, a, input, textarea')].filter(element => {
          let current: HTMLElement | null = element
          while (current) {
            const styles = window.getComputedStyle(current)
            if (styles.display === 'none' || styles.visibility === 'hidden' || styles.opacity === '0') return false
            current = current.parentElement
          }
          const rect = element.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < document.documentElement.clientWidth
        })
        const unusable = interactive.filter(element => {
          const rect = element.getBoundingClientRect()
          const styles = window.getComputedStyle(element)
          return rect.width < 1 || rect.height < 1 || styles.pointerEvents === 'none' || rect.left < -1 || rect.right > viewportWidth + 1
        }).map(element => element.outerHTML.slice(0, 120))
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          unusable
        }
      })
      expect(metrics.overflow, `${username} at ${width}px has horizontal overflow`).toBe(false)
      expect(metrics.unusable, `${username} at ${width}px has unusable controls`).toEqual([])
    }
    expect(pageErrors, `${width}px page errors`).toEqual([])
    expect(consoleErrors, `${width}px console errors`).toEqual([])
    await context.close()
  }
})

test('login page links to a usable patient registration form', async ({ page }) => {
  await openLogin(page)
  await page.getByRole('link', { name: '注册患者账号' }).click()
  await expect(page).toHaveURL(/\/register$/)
  await expect(page.getByRole('heading', { name: '注册患者账号', exact: true })).toBeVisible()
  await expect(page.getByLabel('姓名')).toBeVisible()
  await expect(page.getByLabel('身份证号')).toBeVisible()
  await page.getByRole('link', { name: '返回登录' }).click()
  await expect(page).toHaveURL(/\/login$/)
})

test('real manual collaboration actions complete through the role workspaces', async ({ page }, testInfo) => {
  // This workflow mutates shared demo rows (slot inventory, payments and queue state).
  // Run it once on desktop; the responsive suite above covers mobile interaction geometry.
  test.skip(testInfo.project.name === 'mobile', 'Stateful collaboration flow is intentionally single-run.')
  const redFlagComplaint = '今天突然胸痛并伴有呼吸困难，活动后更明显，我想尽快就诊并由人工人员处理。'
  await login(page, 'huimin')
  await expect(page).toHaveURL(/\/patient\/case$/)
  await page.locator('.composer-box textarea').fill(redFlagComplaint)
  await page.getByRole('button', { name: /^发送/ }).click()
  await expect(page.locator('.chat-line--user').last()).toContainText('胸痛')
  await expect(page.locator('.chat-line--assistant').last().locator('.chat-bubble')).not.toContainText('正在整理', { timeout: 30000 })
  await page.getByRole('button', { name: '开始风险分流', exact: true }).click()
  await expect(page.locator('.risk-notice')).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('heading', { name: '请优先线下急诊处理', exact: true })).toBeVisible()

  await login(page, 'nurse')
  await expect(page).toHaveURL(/\/triage\/inbox$/)
  await expect(page.locator('.queue-item').first()).toBeVisible()
  await page.locator('.queue-item').first().click()
  await page.getByLabel('临床复核备注').fill('高风险症状已复核，转人工医生继续处理。')
  await page.getByRole('button', { name: '转人工医生', exact: true }).click()
  // 队列可能同时存在其他患者；验证本次操作的真实反馈，而不是把“队列为空”当成转交成功条件。
  await expect(page.getByRole('status')).toContainText('已转人工医生', { timeout: 30000 })

  const normalComplaint = '我从昨天开始咳嗽，伴有咳痰，活动后更明显，没有发热和呼吸困难，我想预约呼吸内科门诊。'
  await login(page, 'patient')
  await expect(page).toHaveURL(/\/patient\/case$/)
  await page.getByRole('button', { name: '开始新咨询', exact: true }).click()
  await expect(page.locator('.thread-count')).toHaveText('0 条记录')
  await page.locator('.composer-box textarea').fill(normalComplaint)
  await page.getByRole('button', { name: /^发送/ }).click()
  await expect(page.locator('.chat-line--user').last()).toContainText('咳嗽')
  await expect(page.locator('.chat-line--assistant').last().locator('.chat-bubble')).not.toContainText('正在整理', { timeout: 30000 })
  await page.getByRole('button', { name: '开始风险分流', exact: true }).click()
  await expect(page.getByRole('heading', { name: '选择号源并提交预约', exact: true })).toBeVisible({ timeout: 30000 })
  await page.locator('.next-action-panel .slot-card').first().click()
  await page.getByRole('button', { name: '提交预约申请', exact: true }).click()
  await expect(page.locator('.next-action-panel .notice--success')).toBeVisible()
  await expect(page.locator('.next-action-panel .payment-countdown')).toBeVisible()

  await page.goto(`${base}/patient/progress`)
  await expect(page).toHaveURL(/\/patient\/progress$/)
  const payButton = page.getByRole('button', { name: '余额支付', exact: true }).first()
  await expect(payButton).toBeVisible()
  const payResponse = page.waitForResponse(r => r.url().includes('/v2/api/patient/payment/pay') && r.request().method() === 'POST')
  await payButton.click()
  expect((await payResponse).status()).toBe(200)
  await expect(page.getByRole('button', { name: '余额支付', exact: true })).toHaveCount(0, { timeout: 30000 })

  // 真实门诊闭环要求先由服务台核验到院，再允许医生结诊。
  const registrations = await apiRequest(page, '/patient/registrations')
  expect(registrations.status).toBe(200)
  const paidRegistration = (registrations.body.data || []).find((row: any) => row.payment_status === 'PAID' && !['DONE', 'CANCELLED', 'EXPIRED'].includes(row.status))
  expect(paidRegistration).toBeTruthy()
  await login(page, 'frontdesk')
  const checkIn = await apiRequest(page, `/frontdesk/registration/check-in?registrationId=${paidRegistration.registration_id || paidRegistration.id}`, 'POST')
  expect(checkIn.status).toBe(200)

  await login(page, 'doctor')
  await expect(page).toHaveURL(/\/doctor\/queue$/)
  await expect(page.getByRole('heading', { name: '接诊队列', exact: true })).toBeVisible()
  await page.getByLabel('⑥ 临床诊断').fill('已确认主诉、既往史和过敏史。')
  await page.getByLabel('⑦ 处理意见').fill('按现场医护判断继续处理，必要时复诊。')
  await page.getByRole('button', { name: '保存草稿', exact: true }).click()
  await expect(page.getByText('病历草稿已保存。')).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: '提交病历并结诊', exact: true }).click()
  await expect(page.getByText('病历已提交并完成本次接诊。')).toBeVisible({ timeout: 30000 })
})
