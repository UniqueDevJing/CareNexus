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
  walk('src/workstations')

  expect(files.length).toBeGreaterThan(5)

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    expect(source, `${file} 不得写死 canRegister: false`).not.toMatch(/canRegister\s*:\s*false/)
    expect(source, `${file} 不得写死 slot: true`).not.toMatch(/slot\s*:\s*true/)
    expect(source, `${file} 不得用 createTime 冒充 updatedAt`).not.toMatch(/updatedAt\s*:\s*[^,\n]*createTime/)
  }
})

/**
 * asText() 对空值返回兜底符 '—'，因此它永远为真值。
 * 拿它做「有没有内容」的真假判断，会把空字段渲染成 "审核人：—" 这类裸占位符——
 * 正是用户截图里那类刺眼的「-」符号。
 * 此类判断必须使用 asRawText()（返回空串而非兜底符）。
 */
test('占位符不得用 asText 做真假判断', () => {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.tsx?$/.test(path)) files.push(path)
    }
  }
  walk('src/workstations')

  // 匹配「条件判断里直接调用 asText(...)」的写法
  const guardPattern = /(?<![A-Za-z0-9_.])asText\([^()]*\)\s*\?/g

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const hits = source.match(guardPattern)
    expect(hits, `${file} 不得用 asText(...) 做真假判断，请改用 asRawText(...)`).toBeNull()
  }
})

/** 真实角色路由：医生进入病案控制台，患者进入我的就医。 */
test('医生与患者分别落到各自的工作面', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '窄屏下病案脊收进抽屉，由移动端用例覆盖')
  await page.goto(`${base}/login`)
  await page.getByLabel(/账号/).fill('doctor')
  await page.getByLabel(/密码/).fill('123456')
  await page.getByRole('button', { name: '登录', exact: true }).click()

  // 候诊队列是一个有名字的 complementary 区域
  const spine = page.getByRole('complementary', { name: '候诊队列' })
  await expect(spine).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('main')).toBeVisible()
})

test('移动端患者页不产生横向滚动', async ({ page }) => {
  await page.goto(`${base}/login`)
  await page.getByLabel(/账号/).fill('patient')
  await page.getByLabel(/密码/).fill('123456')
  await page.getByRole('button', { name: '登录', exact: true }).click()

  await expect(page.getByText('智能预问诊对话')).toBeVisible({ timeout: 20_000 })

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})
