import { defineConfig } from '@playwright/test'

// Runs the audit suite against the built Nginx + backend validation stack.
// The stack is intentionally isolated and uses seeded demo data plus mock LLM.
export default defineConfig({
  testDir: './audit-e2e',
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:8083/CareNexus/',
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'tablet', testMatch: '**/roles.spec.js', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'mobile', testMatch: '**/roles.spec.js', use: { viewport: { width: 375, height: 812 } } }
  ]
})
