import { test, expect } from '@playwright/test'

const authStates = new Map()

async function login(page, username) {
  await page.goto('./login')
  await page.getByPlaceholder('输入用户名').fill(username)
  await page.getByPlaceholder('输入密码', { exact: true }).fill('123456')
  await page.locator('button[type=submit]').click()
}

async function openAs(browser, username) {
  const context = await browser.newContext({ storageState: authStates.get(username) })
  return { context, page: await context.newPage() }
}

test.beforeAll(async ({ browser }) => {
  for (const [role, destination] of [['patient', 'patient/pre'], ['nurse', 'nurse/triage'], ['doctor', 'doctor/console'], ['admin', 'admin/dashboard']]) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await login(page, role)
    await expect(page).toHaveURL(new RegExp(destination))
    authStates.set(role, await context.storageState())
    await context.close()
  }
})

for (const [role, destination] of [['patient','patient/pre'],['nurse','nurse/triage'],['doctor','doctor/console'],['admin','admin/dashboard']]) {
  test(`${role} real session mounts workspace without failed APIs`, async ({ browser }) => {
    const failures = []
    const session = await openAs(browser, role)
    const { page } = session
    page.on('response', response => { if (response.url().includes('/v2/api/') && response.status() >= 400) failures.push(`${response.status()} ${new URL(response.url()).pathname}`) })
    await page.goto(`./${destination}`)
    await expect(page).toHaveURL(new RegExp(destination))
    await expect(page.locator('main')).toBeVisible()
    // 患者工作台可能保持 SSE/状态请求，真实验收使用固定观察窗口，不把长连接误判为页面未完成。
    await page.waitForTimeout(2000)
    expect(failures).toEqual([])
    if (role === 'patient') {
      await page.goto('./admin/dashboard')
      await expect(page).toHaveURL(/patient\/pre/)
      await expect(page.getByRole('button', { name: '发送', exact: false })).toBeDisabled()
    }
    if (role === 'admin') {
      await page.goto('./patient/pre')
      await expect(page).toHaveURL(/admin\/dashboard/)
      await expect(page.locator('.app-shell')).toHaveAttribute('data-role', 'admin')
      await expect(page.getByRole('heading', { name: '智能预问诊' })).toHaveCount(0)
    }
    await session.context.close()
  })
}

test('multiline SSE preserves text without protocol prefixes', async ({ browser }) => {
  const session = await openAs(browser, 'patient')
  const { page } = session
  await page.goto('./patient/pre')
  await expect(page).toHaveURL(/patient\/pre/)
  await page.route('**/v2/api/patient/chat', route => route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data:第一行\ndata:第二行\n\ndata:[DONE]\n\n' }))
  await page.locator('textarea').first().fill('咳嗽两天')
  await page.getByRole('button', { name: '发送', exact: false }).click()
  await expect(page.locator('.message-row.bot .message-content p').last()).toHaveText('第一行\n第二行')
  await session.context.close()
})

test('admin can open every management route against the real backend', async ({ browser }) => {
  const session = await openAs(browser, 'admin')
  const { page } = session
  const routes = [
    'admin/dashboard', 'admin/tools', 'admin/knowledge', 'admin/aiconfig', 'admin/usage',
    'admin/basedata', 'admin/symptoms', 'admin/prompts', 'admin/knowledge/docs',
    'admin/knowledge/chunks', 'admin/knowledge/search', 'admin/tools/logs', 'admin/agent-runs'
  ]
  const failures = []
  page.on('response', response => {
    if (response.url().includes('/v2/api/') && response.status() >= 400) failures.push(`${response.status()} ${new URL(response.url()).pathname}`)
  })
  await login(page, 'admin')
  for (const route of routes) {
    await page.goto(route)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(500)
    const viewport = await page.evaluate(() => ({ clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }))
    expect(viewport.scrollWidth, `${route} overflows horizontally`).toBeLessThanOrEqual(viewport.clientWidth + 1)
  }
  expect(failures).toEqual([])
  await session.context.close()
})

test('patient payment guard reflects real zero-balance safety boundary', async ({ browser }) => {
  const session = await openAs(browser, 'patient')
  const { page } = session
  const failures = []
  page.on('response', response => {
    if (response.url().includes('/v2/api/') && response.status() >= 400) failures.push(`${response.status()} ${new URL(response.url()).pathname}`)
  })
  await login(page, 'patient')
  await page.goto('./patient/bills')
  await expect(page.locator('main')).toBeVisible()
  await page.waitForTimeout(1000)

  const unpaid = page.getByRole('button', { name: /立即支付/ }).first()
  if (await unpaid.count() === 0) {
    test.info().annotations.push({ type: 'skip', description: '当前真实演示数据没有待支付账单，无法触发余额边界。' })
    await session.context.close()
    return
  }

  await unpaid.click()
  await expect(page.getByText('余额不足，请联系门诊服务台充值或更换已接入的支付方式。')).toBeVisible()
  await expect(page.getByRole('button', { name: '确认支付', exact: true })).toBeDisabled()
  expect(failures).toEqual([])
  await session.context.close()
})
