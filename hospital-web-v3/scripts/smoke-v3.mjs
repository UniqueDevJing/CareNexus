import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const BASE = 'http://127.0.0.1:5194/CareNexus'
const OUT = 'smoke-shots'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ headless: true })
const errors = []

async function login(page, username) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByLabel('账号').fill(username)
  await page.getByLabel('密码').fill('123456')
  await Promise.all([
    page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 15_000 }).catch(() => {}),
    page.getByRole('button', { name: '登录工作台' }).click()
  ])
  await page.waitForTimeout(800)
}

const CASES = [
  { name: 'doctor', user: 'doctor', path: '/doctor/queue?demo=1', marks: ['接诊队列', '患者全息证据链'] },
  { name: 'ops', user: 'admin', path: '/ops/runs?demo=1', marks: ['Agent 执行', 'Agent 证据台'] },
  { name: 'patient', user: 'patient', path: '/patient/case?ui-v3=patient&demo=1', marks: ['我的就医进展'] }
]

for (const theme of ['light', 'dark']) {
  for (const c of CASES) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.on('pageerror', err => errors.push(`[${theme}/${c.name}] ${err.message}`))
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.evaluate(t => localStorage.setItem('carenexus_theme', t), theme)
    await login(page, c.user)
    await page.evaluate(() => localStorage.setItem('carenexus_ui_v3', 'all'))
    await page.goto(`${BASE}${c.path}`, { waitUntil: 'domcontentloaded' })
    await page.evaluate(t => {
      localStorage.setItem('carenexus_theme', t)
      document.documentElement.setAttribute('data-theme', t)
    }, theme)
    await page.reload({ waitUntil: 'networkidle', timeout: 15_000 }).catch(() => {})
    await page.waitForTimeout(600)

    const shot = `${OUT}/${c.name}-${theme}.png`
    await page.screenshot({ path: shot, fullPage: true })
    const text = await page.evaluate(() => document.body.innerText)
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const marks = Object.fromEntries(c.marks.map(m => [m, text.includes(m)]))
    console.log(JSON.stringify({
      theme, page: c.name, url: page.url(), bg, textLen: text.length, marks, shot
    }))
    await page.close()
  }
}

await browser.close()
if (errors.length) {
  console.error('PAGE_ERRORS:\n' + errors.join('\n'))
  process.exitCode = 1
} else {
  console.log('SMOKE_OK')
}
