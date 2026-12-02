import { expect, test } from '@playwright/test'

const workspaces = [
  ['doctor', '/doctor/console', '医生工作台'],
  ['nurse', '/nurse/triage', '护士工作台'],
  ['admin', '/admin/agent-runs', 'Agent执行时间线']
]

for (const [role, path, heading] of workspaces) {
  test(`${role} workspace keeps a clean empty state when APIs return no records`, async ({ page }) => {
    const errors = []
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.addInitScript(({ role }) => localStorage.setItem('hospital_user', JSON.stringify({ username: role, name: role, role })), { role })
    await page.route('**/v2/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data: [] }) }))
    await page.goto(`/CareNexus${path}`)
    await expect(page.getByText(heading, { exact: false }).first()).toBeVisible()
    await expect(page.locator('main')).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(errors).toEqual([])
  })
}

test('role boundary redirects a stale patient URL before patient UI mounts', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'admin', name: '系统管理员', role: 'ADMIN' })))
  await page.route('**/v2/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data: [] }) }))
  await page.goto('/CareNexus/patient/pre')
  await expect(page).toHaveURL(/\/CareNexus\/admin\/dashboard$/)
  await expect(page.locator('.app-shell[data-role="admin"][data-workspace="admin"]')).toBeVisible()
  await expect(page.getByText('运营看板', { exact: false }).first()).toBeVisible()
  await expect(page.getByText('智能预问诊', { exact: false })).toHaveCount(0)
})

test('admin workspace stays within the viewport at every supported breakpoint', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'admin', name: '系统管理员', role: 'admin' })))
  await page.route('**/v2/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data: [] }) }))
  await page.goto('/CareNexus/admin/dashboard')
  await expect(page.locator('.app-shell[data-role="admin"]')).toBeVisible()
  const viewport = await page.evaluate(() => ({ clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }))
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1)
})

test('admin dashboard exposes data source and latest client sync state', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'admin', name: '系统管理员', role: 'admin' })))
  await page.route('**/v2/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data: [] }) }))
  await page.goto('/CareNexus/admin/dashboard')
  await expect(page.locator('.dashboard-data-context')).toContainText('以本次运营接口返回结果为准')
  await expect(page.locator('.dashboard-data-context')).toContainText('本页同步于')
  await expect(page.locator('.dashboard-data-status')).toContainText('来源：运营接口')
})

test('execution records expose source context and recover filtered results', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'admin', name: '系统管理员', role: 'admin' })))
  await page.route('**/v2/api/**', route => {
    const url = route.request().url()
    const body = url.endsWith('/admin/dashboard/runs')
      ? { code: 200, data: [{ run_id: 701, status: 'DONE', final_department_name: '呼吸内科', final_doctor_name: '张医生', cost_ms: 128, create_time: '2026-12-02 10:20:00' }] }
      : { code: 200, data: [] }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/CareNexus/admin/agent-runs')
  await expect(page.locator('.execution-data-context')).toContainText('Agent 运行记录')
  await expect(page.locator('.execution-data-context')).toContainText('来源：Agent 运行接口')
  await expect(page.locator('.execution-row')).toContainText('Run #701')
  await page.getByRole('button', { name: /需关注/ }).click()
  await expect(page.locator('.execution-empty')).toContainText('没有符合条件的记录')
  await page.locator('.execution-clear').click()
  await expect(page.locator('.execution-row')).toContainText('Run #701')
  const viewport = await page.evaluate(() => ({ clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }))
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1)
})

test('nurse triage list makes red-flag priority explicit', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'nurse', name: '值班护士', role: 'nurse' })))
  await page.route('**/v2/api/**', route => {
    const url = route.request().url()
    const body = url.endsWith('/nurse/triage/queue')
      ? { code: 200, data: [{ suggestion_id: 101, patient_name: '李女士', department_name: '急诊医学科', status: 'PENDING', red_flag: true, queue_code: 'TRIAGE-101' }] }
      : { code: 200, data: [] }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/CareNexus/nurse/triage')
  await expect(page.locator('.nurse-row .queue-status.alert')).toHaveText('风险优先')
  await expect(page.locator('.nurse-row')).toContainText('风险优先')
})

test('nurse empty triage uses one focused empty state', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'nurse', name: '值班护士', role: 'nurse' })))
  await page.route('**/v2/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data: [] }) }))
  await page.goto('/CareNexus/nurse/triage')
  await expect(page.locator('.nurse-grid.nurse-grid--empty')).toBeVisible()
  await expect(page.locator('.nurse-grid .canvas-placeholder')).toHaveCount(0)
})

test('patient navigation is grouped by the task a patient came to complete', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'patient', name: '患者演示', role: 'patient' })))
  await page.route('**/v2/api/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data: [] }) }))
  await page.goto('/CareNexus/patient/pre')
  await expect(page.locator('.nav-section')).toHaveText(['当前就诊', '就诊进展', '费用与用药'])
  await expect(page.locator('.nav-item')).toHaveCount(5)
})

test('patient records mark an elapsed appointment as expired and keep text aligned', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'patient', name: '患者演示', role: 'patient' })))
  await page.route('**/v2/api/**', route => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/patient/registrations')
      ? [{ id: 501, work_date: '2020-01-01', period: 'PM', status: 'PAID', payment_status: 'PAID', department_name: '呼吸内科', doctor_name: '测试医生' }]
      : []
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  await page.goto('/CareNexus/patient/records')

  const appointment = page.locator('.timeline-card').first()
  await expect(appointment).toContainText('已过期')
  await expect(appointment).not.toContainText('待就诊')

  const layout = await page.locator('.records-intro').evaluate(element => {
    const title = element.querySelector('h2').getBoundingClientRect()
    const description = element.querySelector('p').getBoundingClientRect()
    const workspace = document.querySelector('.records-workspace')
    return {
      leftDelta: Math.abs(title.left - description.left),
      overflow: workspace.scrollWidth - workspace.clientWidth
    }
  })
  expect(layout.leftDelta).toBeLessThanOrEqual(1)
  expect(layout.overflow).toBeLessThanOrEqual(1)
})

test('patient bills keep the registration identity block aligned', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hospital_user', JSON.stringify({ username: 'patient', name: '患者演示', role: 'patient' })))
  await page.route('**/v2/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/patient/payment/balance')
      ? { balance: 0 }
      : path.endsWith('/patient/payment/bills')
        ? [{ id: 2, bill_type: 'REGISTRATION', description: '门诊挂号', amount: 30, status: 'UNPAID', department_name: '神经内科', doctor_name: '费医生', create_time: '2026-11-28T18:29:46' }]
        : []
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })
  await page.goto('/CareNexus/patient/bills')

  const card = page.locator('.billing-card').first()
  await expect(card).toContainText('REGISTRATION · #2')
  await expect(card).toContainText('神经内科')
  const layout = await card.evaluate(element => {
    const icon = element.querySelector('.billing-type__icon').getBoundingClientRect()
    const copy = element.querySelector('.billing-type__copy').getBoundingClientRect()
    return {
      copyStartsAfterIcon: copy.left >= icon.right + 8,
      copyHeight: copy.height,
      overflow: element.scrollWidth - element.clientWidth
    }
  })
  expect(layout.copyStartsAfterIcon).toBe(true)
  expect(layout.copyHeight).toBeGreaterThan(30)
  expect(layout.overflow).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileLayout = await page.evaluate(() => ({ clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }))
  expect(mobileLayout.scrollWidth).toBeLessThanOrEqual(mobileLayout.clientWidth + 1)
})
