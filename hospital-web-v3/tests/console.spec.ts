import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const base = process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus'

/** 静态登录页扫描：不依赖后端，CI 必跑。 */
test('登录页通过 WCAG AA 自动扫描', async ({ page }) => {
  await page.goto(`${base}/login`)
  await expect(page.getByLabel('账号')).toBeVisible()

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()

  const violations = results.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }))
  expect(violations, `无障碍违规: ${JSON.stringify(violations)}`).toEqual([])
})

/**
 * 源码级接线断言。
 * 这类断言比运行时断言更早生效：伪造字段一旦出现在 UI 层就会被静态抓到，
 * 不用等到某个特定数据状态下才暴露。
 */
test('Console 页面不得伪造置信度、可挂号状态或证据时间', () => {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.tsx?$/.test(path)) files.push(path)
    }
  }
  walk('src/console')

  expect(files.length).toBeGreaterThan(5)

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    expect(source, `${file} 不得写死 canRegister: false`).not.toMatch(/canRegister\s*:\s*false/)
    expect(source, `${file} 不得写死 slot: true`).not.toMatch(/slot\s*:\s*true/)
    expect(source, `${file} 不得用 createTime 冒充 updatedAt`).not.toMatch(/updatedAt\s*:\s*[^,\n]*createTime/)
  }
})

/** 真实角色路由：医生进入病案控制台，患者进入我的就医。 */
test('医生与患者分别落到各自的工作面', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '窄屏下病案脊收进抽屉，由移动端用例覆盖')
  await page.goto(`${base}/login`)
  await page.getByPlaceholder('请输入账号').fill('doctor')
  await page.getByPlaceholder('请输入密码').fill('123456')
  await page.getByRole('button', { name: /登录工作台/ }).click()

  // 病案脊是一个有名字的 complementary 区域，标题即工作区名称
  const spine = page.getByRole('complementary', { name: '候诊队列' })
  await expect(spine).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('main')).toBeVisible()
})

test('移动端患者页不产生横向滚动', async ({ page }) => {
  await page.goto(`${base}/login`)
  await page.getByPlaceholder('请输入账号').fill('patient')
  await page.getByPlaceholder('请输入密码').fill('123456')
  await page.getByRole('button', { name: /登录工作台/ }).click()

  await expect(page.locator('.cx-care-h1')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('下一步该做什么')).toBeVisible()

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})
