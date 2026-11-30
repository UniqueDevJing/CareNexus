import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './audit-e2e',
  workers: 1,
  fullyParallel: false,
  use: { baseURL: 'http://127.0.0.1:5194/CareNexus/', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'tablet', testMatch: '**/roles.spec.js', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'mobile', testMatch: '**/roles.spec.js', use: { viewport: { width: 375, height: 812 } } }
  ],
  webServer: [
    {
      command: 'mvn -q spring-boot:run "-Dspring-boot.run.arguments=--server.port=18093 --hospital.security.rate-limit.enabled=false"',
      cwd: '../hospital-v2',
      url: 'http://127.0.0.1:18093/v2/api/health',
      reuseExistingServer: false,
      timeout: 120000
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5194',
      url: 'http://127.0.0.1:5194/CareNexus/login',
      env: { V2_BACKEND: 'http://127.0.0.1:18093' },
      reuseExistingServer: false,
      timeout: 120000
    }
  ]
})
