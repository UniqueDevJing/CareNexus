import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/**
 * 无障碍巡检：8 个工作面 × 明暗双主题，逐个跑 axe（WCAG 2.1 A/AA）。
 *
 * 放在 Playwright 里而不是独立脚本，是为了复用 playwright.config.ts 的 webServer
 * 生命周期——独立脚本需要后端与前端已经在跑，进不了 CI。
 *
 * 亮色主题必须单独扫：同一个语义令牌在两种底色上的对比度不同，
 * 之前只在暗色下扫过，结果亮色的微字号 4.33:1 漏到了线上。
 */

const base = process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus'

const SURFACES = [
  { user: 'doctor', name: '医生 · 病案控制台', path: '/doctor' },
  { user: 'frontdesk', name: '服务台 · 预约受理', path: '/frontdesk' },
  { user: 'nurse', name: '护士 · 分流复核', path: '/triage' },
  { user: 'patient', name: '患者 · 我的就医', path: '/care' },
  { user: 'admin', name: '运营 · Agent 运行流', path: '/ops' },
  { user: 'clinical', name: '治理 · 风险规则', path: '/clinical/rules' },
  { user: 'clinical', name: '治理 · 知识来源', path: '/clinical/evidence' },
  { user: 'clinical', name: '治理 · 质量回看', path: '/clinical/quality' }
]

const THEMES = [
  { key: 'dark', label: '暗色' },
  { key: 'light', label: '亮色' }
] as const

async function login(page: import('@playwright/test').Page, user: string) {
  await page.goto(`${base}/login`)
  await page.getByPlaceholder('请输入账号').fill(user)
  await page.getByPlaceholder('请输入密码').fill('123456')
  await page.getByRole('button', { name: /登录工作台/ }).click()
  await page.waitForTimeout(1400)
}

for (const surface of SURFACES) {
  for (const theme of THEMES) {
    test(`${surface.name} · ${theme.label}主题通过 WCAG AA`, async ({ page }) => {
      await login(page, surface.user)
      await page.goto(`${base}${surface.path}`)
      await page.waitForTimeout(1200)

      // 页面按角色落默认主题；要扫另一种就手动切
      const current = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
      if (current !== theme.key) {
        const toggle = page
          .locator('header button[aria-label*="切换到亮色"], header button[aria-label*="切换到暗色"]')
          .first()
        await expect(toggle).toBeVisible()
        await toggle.click()
        await page.waitForTimeout(500)
      }
      expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme.key)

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
}
