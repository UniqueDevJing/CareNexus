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

// 全部 18 个工作面标签页（与 src/app/workspaces.ts 导航一一对应）
const SURFACES = [
  { user: 'patient', name: '患者 · 智能分诊', path: '/care/triage' },
  { user: 'patient', name: '患者 · 就诊记录', path: '/care/visits' },
  { user: 'patient', name: '患者 · 健康档案', path: '/care/records' },
  { user: 'patient', name: '患者 · 家庭成员', path: '/care/profiles' },
  { user: 'frontdesk', name: '服务台 · 预约受理', path: '/frontdesk/requests' },
  { user: 'frontdesk', name: '服务台 · 号源排班', path: '/frontdesk/schedule' },
  { user: 'nurse', name: '护士 · 复核队列', path: '/triage/inbox' },
  { user: 'nurse', name: '护士 · 药房核对', path: '/triage/pharmacy' },
  { user: 'nurse', name: '护士 · 结果回传', path: '/triage/exams' },
  { user: 'doctor', name: '医生 · 接诊病案', path: '/doctor/emr' },
  { user: 'doctor', name: '医生 · 检查处方', path: '/doctor/orders' },
  { user: 'doctor', name: '医生 · 出诊排班', path: '/doctor/schedule' },
  { user: 'clinical', name: '治理 · 循证来源', path: '/clinical/evidence' },
  { user: 'clinical', name: '治理 · 规则与映射', path: '/clinical/rules' },
  { user: 'clinical', name: '治理 · 质量 KPI', path: '/clinical/quality' },
  { user: 'admin', name: '运营 · Agent 运行', path: '/ops/traces' },
  { user: 'admin', name: '运营 · 基准评测', path: '/ops/eval' },
  { user: 'admin', name: '运营 · 网关与审计', path: '/ops/gateway' }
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
