import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const base = process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus'

/**
 * 无障碍门禁：只对静态登录页做 WCAG AA 扫描，不依赖后端。
 * 工作台页面需真实会话，留给集成环境；此处先守住可离线验证的入口。
 */
test('login page passes WCAG AA automated scan', async ({ page }) => {
  await page.goto(`${base}/login`)
  await expect(page.getByLabel('账号')).toBeVisible()

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()

  const violations = results.violations.map(v => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.length
  }))
  expect(violations, `无障碍违规: ${JSON.stringify(violations)}`).toEqual([])
})

/**
 * v3 接线契约已移入领域自检（npm run test:domain），不再用恒真断言占位。
 * 带会话的 Doctor / Ops / Patient 三页扫描见 evidence-accessibility-v3.spec.ts，
 * 需在提供会话的集成环境执行。
 */
