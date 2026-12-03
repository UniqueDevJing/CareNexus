import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: process.env.FRONTEND_BASE_URL || 'http://127.0.0.1:5194/CareNexus',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'mvn -q spring-boot:run "-Dspring-boot.run.arguments=--server.port=18093 --hospital.security.rate-limit.enabled=false"',
      cwd: '../hospital-v2',
      url: 'http://127.0.0.1:18093/v2/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5194',
      cwd: '.',
      url: 'http://127.0.0.1:5194/CareNexus/login',
      env: { VITE_BACKEND: 'http://127.0.0.1:18093' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
})
