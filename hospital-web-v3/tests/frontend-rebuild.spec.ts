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

test('all role workspaces load through the real backend session', async ({ page, context }) => {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()) })
  page.on('pageerror', error => pageErrors.push(error.message))

  for (const [username, path, heading] of roles) {
    await context.clearCookies()
    await page.goto(`${base}/login`)
    await page.getByLabel('账号').fill(username)
    await page.getByLabel('密码').fill('123456')
    await page.getByRole('button', { name: /登录/ }).click()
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
  await page.goto(`${base}/login`)
  await page.getByRole('button', { name: /登录/ }).click()
  await expect(page).toHaveURL(/\/patient\/case$/)
  const composer = page.locator('.composer-box textarea')
  await composer.fill('我从昨晚开始胸闷，活动后更明显')
  await page.getByRole('button', { name: /^发送/ }).click()
  await expect(page.locator('.chat-line--user').last()).toContainText('我从昨晚开始胸闷')
  await expect(page.locator('.chat-line--assistant').last().locator('.chat-bubble')).not.toHaveText('正在整理…', { timeout: 30000 })
})

test('patient workspace remains usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/login`)
  await page.getByRole('button', { name: /登录/ }).click()
  await expect(page).toHaveURL(/\/patient\/case$/)
  await expect(page.getByRole('heading', { name: '当前就医事件' })).toBeVisible()
  const metrics = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth + 1, width: document.documentElement.scrollWidth }))
  expect(metrics.overflow, `narrow viewport overflow: ${metrics.width}px`).toBe(false)
})
