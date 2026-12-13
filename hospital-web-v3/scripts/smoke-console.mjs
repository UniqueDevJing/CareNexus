/**
 * Console 冒烟：真实登录 → 六个角色工作站 → 单轨暗色截图 + DOM 断言。
 * 只做只读巡检，不触发任何写业务动作。
 */
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const BASE = process.env.CX_BASE ?? 'http://127.0.0.1:5194/CareNexus'
const OUT = process.env.CX_OUT ?? 'smoke-out'

mkdirSync(OUT, { recursive: true })

const ACCOUNTS = [
  { user: 'doctor', pass: '123456', role: '医生', path: '/doctor/emr', marks: ['候诊队列', '结构化病历', '检查与处方', '我的出诊排班'] },
  { user: 'admin', pass: '123456', role: '运营', path: '/ops/traces', marks: ['平台运营台', 'Agent 运行', '基准评测', '网关与审计'] },
  { user: 'patient', pass: '123456', role: '患者', path: '/care/triage', marks: ['我的就医', '智能分诊'] },
  { user: 'nurse', pass: '123456', role: '护士', path: '/triage/inbox', marks: ['风险分流台', '复核队列'] },
  { user: 'frontdesk', pass: '123456', role: '服务台', path: '/frontdesk/requests', marks: ['门诊服务台', '预约受理'] },
  // 治理台也纳入巡检：它同样是完整工作面，此前只有 axe 覆盖、没有截图与文案断言
  { user: 'clinical', pass: '123456', role: '治理', path: '/clinical/rules', marks: ['临床治理台', '红旗规则与症状映射', '症状标签'] }
]

const browser = await chromium.launch()
const errors = []
const report = []

async function login(page, account) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByPlaceholder('请输入账号').fill(account.user)
  await page.getByPlaceholder('请输入密码').fill(account.pass)
  await page.getByRole('button', { name: /登录工作台/ }).click()
  await page.waitForTimeout(1400)
  const url = page.url()
  return url
}

for (const account of ACCOUNTS) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`[${account.role}] ${error.message}`))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(`[${account.role}] console: ${msg.text().slice(0, 200)}`)
  })

  try {
    const url = await login(page, account)
    if (url.includes('/login')) {
      report.push(`SKIP  ${account.role}（${account.user}）账号不可用`)
      await context.close()
      continue
    }

    await page.goto(`${BASE}${account.path}`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(2200)

    const html = await page.locator('body').innerText()
    const missing = account.marks.filter(mark => !html.includes(mark))

    // 主题落盘：按实际生效的主题命名，避免「dark.png 其实是亮色」这种自欺
    const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)

    await page.screenshot({ path: `${OUT}/${account.role}-${theme}.png`, fullPage: false })

    // 医生端：逐个标签切过去，确认每个面板真的有内容
    if (account.path === '/doctor/emr') {
      for (const tabName of ['检查与处方', '我的出诊排班', '结构化病历']) {
        const tab = page.getByRole('tab', { name: tabName }).first()
        if (await tab.count()) {
          await tab.click()
          await page.waitForTimeout(700)
          await page.screenshot({ path: `${OUT}/医生-${tabName}-${theme}.png`, fullPage: false })
        } else {
          errors.push(`[医生] 找不到标签 ${tabName}`)
        }
      }
    }

    // 治理台：切到质量 KPI
    if (account.path === '/clinical/rules') {
      const quality = page.getByRole('link', { name: /质量 KPI/ })
      if (await quality.count()) {
        await quality.click()
        await page.waitForTimeout(900)
        await page.screenshot({ path: `${OUT}/治理-质量KPI-${theme}.png`, fullPage: false })
      } else {
        errors.push('[治理] 找不到质量 KPI 导航')
      }
    }

    // 全站单轨暗色：主题必须是 dark，出现其它值说明主题契约被破坏
    if (theme !== 'dark') errors.push(`[${account.role}] 主题应为 dark，实际为 ${theme}`)

    // 横向溢出检查
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

    report.push(
      `${missing.length === 0 ? 'PASS' : 'FAIL'}  ${account.role}  ${account.path}  theme=${theme} bg=${bodyBg} overflowX=${overflow}${missing.length ? `  缺: ${missing.join(',')}` : ''}`
    )
  } catch (cause) {
    report.push(`FAIL  ${account.role}  ${(cause).message?.slice(0, 160) ?? cause}`)
  }
  await context.close()
}

// 移动端：患者页 390 宽
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`[mobile] ${error.message}`))
  await login(page, { user: 'patient', pass: '123456' })
  await page.goto(`${BASE}/care`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1800)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  await page.screenshot({ path: `${OUT}/患者-390.png`, fullPage: false })
  report.push(`${overflow <= 1 ? 'PASS' : 'FAIL'}  患者 390 宽 overflowX=${overflow}`)
  await context.close()
} catch (cause) {
  report.push(`FAIL  mobile  ${(cause).message?.slice(0, 120) ?? cause}`)
}

await browser.close()

console.log(report.join('\n'))
if (errors.length) {
  console.log('--- page errors ---')
  console.log([...new Set(errors)].slice(0, 20).join('\n'))
}
const failed = report.filter(line => line.startsWith('FAIL')).length
console.log(failed === 0 && errors.length === 0 ? '\nSMOKE_OK' : `\nSMOKE_FAILED  fail=${failed} errors=${errors.length}`)
process.exit(failed === 0 && errors.length === 0 ? 0 : 1)
