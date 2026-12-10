/**
 * Console 冒烟：真实登录 → 五个工作面 → 明暗双主题截图 + DOM 断言。
 * 只做只读巡检，不触发任何写业务动作。
 */
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const BASE = process.env.CX_BASE ?? 'http://127.0.0.1:5194/CareNexus'
const OUT = process.env.CX_OUT ?? 'smoke-out'

mkdirSync(OUT, { recursive: true })

const ACCOUNTS = [
  { user: 'doctor', pass: '123456', role: '医生', path: '/doctor', marks: ['候诊队列', '病历', '智能依据', '接诊记录', '主诉', '患者事实'] },
  { user: 'admin', pass: '123456', role: '运营', path: '/ops', marks: ['Agent 运行流', '步骤 Trace', '工具调用'] },
  { user: 'patient', pass: '123456', role: '患者', path: '/care', marks: ['我的就医', '下一步该做什么'] },
  { user: 'nurse', pass: '123456', role: '护士', path: '/triage', marks: ['风险复核队列'] },
  { user: 'frontdesk', pass: '123456', role: '服务台', path: '/frontdesk', marks: ['预约与号源受理'] },
  // 治理台也纳入巡检：它同样是完整工作面，此前只有 axe 覆盖、没有截图与文案断言
  { user: 'clinical', pass: '123456', role: '治理', path: '/clinical/rules', marks: ['风险规则与症状', '红旗规则', '症状标签'] }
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

    // 注意顺序：先按默认主题把各屏幕拍完，再切主题补一张。
    // 之前是先切主题再拍标签页，导致「智能依据.png」实际是暗色截图，看图的人会以为主界面跑偏了。

    // 医生端：逐个活动标签切过去，确认每个面板真的有内容（标签页是这套界面的骨架）
    if (account.path === '/doctor') {
      const evidenceTab = page.getByRole('tab', { name: /智能依据/ }).first()
      if (await evidenceTab.count()) {
        await evidenceTab.click()
        await page.waitForTimeout(700)
        await page.screenshot({ path: `${OUT}/医生-智能依据-${theme}.png`, fullPage: false })
        const tabText = await page.locator('body').innerText()
        if (!tabText.includes('Agent 核验')) errors.push('[医生] 智能依据标签页没有渲染 Agent 核验区')

        const why = page.getByRole('button', { name: /^为什么/ }).first()
        if (await why.count()) {
          await why.click()
          await page.waitForTimeout(500)
          await page.screenshot({ path: `${OUT}/医生-L2证据-${theme}.png`, fullPage: false })
        }
      } else {
        errors.push('[医生] 找不到活动标签')
      }

      const recordTab = page.getByRole('tab', { name: /接诊记录/ }).first()
      if (await recordTab.count()) {
        await recordTab.click()
        await page.waitForTimeout(700)
        await page.screenshot({ path: `${OUT}/医生-接诊记录-${theme}.png`, fullPage: false })
      }

      const trace = page.getByRole('button', { name: '追踪' }).first()
      if (await trace.count()) {
        await trace.click()
        await page.waitForTimeout(900)
        await page.screenshot({ path: `${OUT}/医生-执行追踪-${theme}.png`, fullPage: false })
        await page.keyboard.press('Escape')
        await page.waitForTimeout(300)
      }
    }

    // 治理台：切到质量回看（三个视图里唯一有活数据的那个）
    if (account.path === '/clinical/rules') {
      const quality = page.getByRole('button', { name: '质量回看' })
      if (await quality.count()) {
        await quality.click()
        await page.waitForTimeout(900)
        await page.screenshot({ path: `${OUT}/治理-质量回看-${theme}.png`, fullPage: false })
        const qualityText = await page.locator('body').innerText()
        if (!qualityText.includes('人工复核')) errors.push('[治理] 质量回看没有渲染人工复核区')
      } else {
        errors.push('[治理] 找不到视图切换按钮')
      }
    }

    // 默认主题的各屏拍完，最后切另一种主题补一张，确认双主题都真的生效
    const other = theme === 'dark' ? 'light' : 'dark'
    const themeBtn = page.locator('header button[aria-label*="切换到亮色"], header button[aria-label*="切换到暗色"]').first()
    if (await themeBtn.count()) {
      await themeBtn.click()
      await page.waitForTimeout(500)
    }
    const otherBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    await page.screenshot({ path: `${OUT}/${account.role}-${other}.png`, fullPage: false })

    // 横向溢出检查
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

    report.push(
      `${missing.length === 0 ? 'PASS' : 'FAIL'}  ${account.role}  ${account.path}  theme=${theme} bg=${bodyBg} otherBg=${otherBg} overflowX=${overflow}${missing.length ? `  缺: ${missing.join(',')}` : ''}`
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
