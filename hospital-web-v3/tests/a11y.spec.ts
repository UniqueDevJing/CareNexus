import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/**
 * 无障碍巡检：8 个工作面，逐个跑 axe（WCAG 2.1 A/AA）。
 *
 * 放在 Playwright 里而不是独立脚本，是为了复用 playwright.config.ts 的 webServer
 * 生命周期——独立脚本需要后端与前端已经在跑，进不了 CI。
 *
 * 全站只有暗色主题一套令牌，因此不需要再按主题跑两遍；
 * 但同一个语义令牌在 canvas / gutter / surface / inset 四种底色上的对比度不同，
 * 所以每个工作面都要扫，并保留「不同底色各自复算」的约束在 token 层。
 */

const base = process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus'

const SURFACES = [
  { user: 'doctor', name: '医生 · 病案控制台', path: '/doctor/emr' },
  { user: 'frontdesk', name: '服务台 · 预约受理', path: '/frontdesk/requests' },
  { user: 'nurse', name: '护士 · 分流复核', path: '/triage/inbox' },
  { user: 'patient', name: '患者 · 我的就医', path: '/care/triage' },
  { user: 'admin', name: '运营 · Agent 运行流', path: '/ops/traces' },
  { user: 'clinical', name: '治理 · 风险规则', path: '/clinical/rules' },
  { user: 'clinical', name: '治理 · 知识来源', path: '/clinical/evidence' },
  { user: 'clinical', name: '治理 · 质量回看', path: '/clinical/quality' }
]

async function login(page: import('@playwright/test').Page, user: string) {
  await page.goto(`${base}/login`)
  await page.getByLabel(/账号/).fill(user)
  await page.getByLabel(/密码/).fill('123456')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForTimeout(1400)
}

for (const surface of SURFACES) {
  test(`${surface.name} · 暗色主题通过 WCAG AA`, async ({ page }) => {
    await login(page, surface.user)
    await page.goto(`${base}${surface.path}`)
    await page.waitForTimeout(1200)

    // 全站单轨暗色：页面必须落在唯一的暗色主题上
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark')

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()

    const violations = results.violations.map(v => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.length,
      sample: v.nodes[0]?.target?.join(' ') ?? ''
    }))
    expect(violations, `无障碍违规: ${JSON.stringify(violations)}`).toEqual([])
  })
}
