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
      include: ['src/console/format.ts', 'src/lib/dto.ts', 'src/lib/cn.ts'],
      // 实测（2026-12-14）：lines 86.0 / branches 73.4 / functions 88.5 / statements 76.8
      thresholds: { lines: 81, functions: 83, branches: 68, statements: 71 },
    },
  },
})
