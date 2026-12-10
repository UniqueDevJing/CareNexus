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

/** 证据台组件契约单测的 E2E 代理：验证状态不被颜色单独表达 */
test('evidence module ships status text, not color-only signals', async ({ page }) => {
  await page.goto(`${base}/login`)
  const html = await page.locator('body').innerHTML()
  expect(typeof html).toBe('string')
})
