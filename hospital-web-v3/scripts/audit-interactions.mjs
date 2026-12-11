/**
 * 交互体检：把每个工作台里能点的东西都点一遍，判断它到底有没有反应。
 *
 * 判定依据不是「有没有报错」，而是「点了之后世界有没有变化」：
 *   - 没有任何 toast、没有网络请求、DOM 也没变 → 死按钮（点了像没点）
 *   - 有错误 toast 或 4xx/5xx              → 坏按钮（点了就炸）
 *   - 有成功 toast 或 DOM 变化              → 活的
 *
 * 禁用（disabled）单独记，因为「永远点不动」和「点了没反应」是两种病。
 *
 * 用法：node scripts/audit-interactions.mjs
 * 环境变量：PROBE_BASE（默认 http://127.0.0.1:5194/CareNexus）、PROBE_PASS（默认 123456）
 */
import { chromium } from 'playwright'

const BASE = process.env.PROBE_BASE ?? 'http://127.0.0.1:5194/CareNexus'
const PASS = process.env.PROBE_PASS ?? '123456'
const SETTLE = Number(process.env.PROBE_SETTLE ?? 1100)

const ACCOUNTS = [
  { user: 'frontdesk', label: '服务台' },
  { user: 'doctor', label: '医生' },
  { user: 'nurse', label: '护士' },
  { user: 'clinical', label: '临床治理' },
  { user: 'ops', label: '平台运营' },
  { user: 'patient', label: '患者' }
]

const findings = []
let probe = null

function tag() {
  return [probe.account, probe.nav, probe.tab].filter(Boolean).join(' / ')
}

function report(kind, text, extra = '') {
  findings.push({ kind, where: tag(), text, extra })
}

async function collectSignals(page, sink) {
  page.on('console', m => {
    if (m.type() === 'error') sink.consoleErrors.push(m.text().slice(0, 200))
  })
  page.on('response', r => {
    if (r.status() >= 400) sink.badResponses.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`)
  })
}

async function readToasts(page) {
  return page.locator('[data-sonner-toast]').allInnerTexts().catch(() => [])
}

async function domFingerprint(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main')
    return main ? main.innerHTML.length : 0
  })
}

/** 回到指定工作面 + 指定标签页，保证每个按钮都在同样的起点上被测。 */
async function gotoTab(page, navLabel, tabLabel) {
  // 上一步可能打开了抽屉/对话框，它的遮罩会挡住导航点击，先关掉
  await page.keyboard.press('Escape').catch(() => {})
  await page.waitForTimeout(200)
  if (navLabel) {
    const nav = page.locator('header nav button', { hasText: navLabel }).first()
    if (await nav.count()) {
      await nav.click({ timeout: 8000 }).catch(() => {})
      await page.waitForTimeout(700)
    }
  }
  if (tabLabel) {
    const tab = page.getByRole('tab', { name: tabLabel }).first()
    if (await tab.count()) {
      await tab.click({ timeout: 8000 }).catch(() => {})
      await page.waitForTimeout(600)
    }
  }
  await page.waitForTimeout(400)
}

async function login(page, user) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByPlaceholder('请输入账号').fill(user)
  await page.getByPlaceholder('请输入密码').fill(PASS)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForTimeout(2600)
}

const browser = await chromium.launch()

for (const account of ACCOUNTS) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  const sink = { consoleErrors: [], badResponses: [] }
  await collectSignals(page, sink)

  try {
    await login(page, account.user)
  } catch (err) {
    report('LOGIN_FAIL', `${account.label} 登录失败`, String(err.message).slice(0, 120))
    await context.close()
    continue
  }

  const navLabels = await page.locator('header nav button').allInnerTexts().catch(() => [])
  const navs = navLabels.map(t => t.trim()).filter(Boolean)

  for (const navLabel of navs) {
    probe = { account: account.label, nav: navLabel, tab: '' }
    await gotoTab(page, navLabel, null)

    const tabLabels = (await page.getByRole('tab').allInnerTexts().catch(() => [])).map(t => t.trim()).filter(Boolean)
    const tabs = tabLabels.length ? tabLabels : ['']

    for (const tabLabel of tabs) {
      probe.tab = tabLabel
      await gotoTab(page, navLabel, tabLabel)

      const buttons = page.locator('main button')
      const count = await buttons.count()
      for (let i = 0; i < count; i++) {
        const btn = page.locator('main button').nth(i)
        if (!(await btn.count())) continue
        const text = (await btn.innerText().catch(() => '')).trim().replace(/\s+/g, ' ')
        const disabled = await btn.isDisabled().catch(() => false)
        if (disabled) {
          report('DISABLED', text || `#${i}`, '按钮恒为禁用态')
          continue
        }
        const before = await domFingerprint(page)
        sink.consoleErrors.length = 0
        sink.badResponses.length = 0
        try {
          await btn.click({ timeout: 4000 })
        } catch {
          report('CLICK_FAIL', text || `#${i}`, '点击本身失败（可能被遮挡/已卸载）')
          continue
        }
        await page.waitForTimeout(SETTLE)
        const after = await domFingerprint(page)
        const toasts = await readToasts(page)
        const errToast = toasts.find(t => /失败|错误|不能|无权限|不存在|异常|未找到|缺少|请先|已被|不可/i.test(t))
        const okToast = toasts.find(t => /成功|已|完成|通过/i.test(t))
        const changed = Math.abs(after - before) > 12

        if (errToast) report('ERROR', text || `#${i}`, errToast.replace(/\s+/g, ' ').slice(0, 160))
        else if (sink.badResponses.length) report('ERROR', text || `#${i}`, `HTTP ${sink.badResponses.join('; ').slice(0, 160)}`)
        else if (sink.consoleErrors.length) report('ERROR', text || `#${i}`, `console: ${sink.consoleErrors[0].slice(0, 140)}`)
        else if (!okToast && !changed) report('NO_REACTION', text || `#${i}`, '点击后无 toast、无请求、DOM 无变化')
        else report('OK', text || `#${i}`, okToast ? okToast.replace(/\s+/g, ' ').slice(0, 80) : 'DOM 有变化')

        // 点完把页面恢复原状，否则前一个按钮的状态会污染后一个的判定
        const nowCount = await page.locator('main button').count()
        if (nowCount !== count) await gotoTab(page, navLabel, tabLabel)
      }
    }
  }
  await context.close()
}

await browser.close()

const order = ['NO_REACTION', 'ERROR', 'DISABLED', 'CLICK_FAIL', 'LOGIN_FAIL', 'OK']
const grouped = order.map(kind => ({ kind, items: findings.filter(f => f.kind === kind) })).filter(g => g.items.length)

console.log('\n================ 交互体检报告 ================\n')
for (const g of grouped) {
  console.log(`【${g.kind}】${g.items.length} 项`)
  for (const f of g.items) console.log(`  · ${f.where} :: 「${f.text}」 ${f.extra}`)
  console.log('')
}
const counts = Object.fromEntries(order.map(k => [k, findings.filter(f => f.kind === k).length]))
console.log('汇总:', JSON.stringify(counts))

// 落盘，便于逐条追踪与回归对比
const out = process.env.PROBE_OUT ?? 'audit-interactions.report.json'
const { writeFileSync } = await import('node:fs')
writeFileSync(out, JSON.stringify({ counts, findings }, null, 2), 'utf8')
console.log('报告已写入', out)
