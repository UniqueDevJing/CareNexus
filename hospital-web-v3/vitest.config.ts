import { defineConfig } from 'vitest/config'

// 单测覆盖率门禁：范围先限核心 helper/DTO（组件靠 e2e+axe 覆盖），
// 阈值按 2026-12-14 实测下浮约 5 个百分点，防回归不卡迭代；范围扩大时同步调阈值。
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
      include: [
        'src/console/format.ts',
        'src/lib/dto.ts',
        'src/lib/cn.ts',
        'src/app/evidence/normalize.ts',
        'src/app/evidence/roleScope.ts',
        'src/domain/evidence/adapter.ts',
      ],
      // 范围已扩展至 evidence 核心纯函数模块；先保留保守基线阈值防止误卡迭代
      thresholds: { lines: 75, functions: 78, branches: 62, statements: 70 },
    },
  },
})
