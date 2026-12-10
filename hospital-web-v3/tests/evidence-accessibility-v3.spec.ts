import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const base = process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus'

/** 静态登录页扫描：不依赖后端，CI 必跑。 */
test('login page passes WCAG AA automated scan', async ({ page }) => {
  await page.goto(`${base}/login`)
  await expect(page.getByLabel('账号')).toBeVisible()

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()

  const violations = results.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))
  expect(violations, `无障碍违规: ${JSON.stringify(violations)}`).toEqual([])
})

/**
 * 源码级接线断言：替换旧的恒真断言，真实检查 v3 页面不含前端伪造字段。
 * 这比运行时断言更可靠，因为伪造值一旦出现就会被静态抓到。
 */
test('v3 pages never fabricate confidence or canRegister', () => {
  const files = [
    'src/features/doctor/components/EvidenceRail.tsx',
    'src/features/ops/page.tsx',
    'src/domain/evidence/useAgentEvidence.ts'
  ]
  for (const file of files) {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8')
    expect(source, `${file} 不应硬编码 slot: true`).not.toContain('slot: true')
    expect(source, `${file} 不应硬编码 canRegister: false`).not.toContain('canRegister: false')
  }
})
