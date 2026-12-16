import { defineConfig, devices } from '@playwright/test'

import { BASE_URL } from './e2e/workspace.js'

// The tests drive the built Studio (`pnpm build` first) through e2e/serve.ts: the CLI serves
// dist/web and edits a throwaway workspace, so a run never touches the fixtures or a real project.

const CI = (process.env.CI ?? '') !== ''
// `pnpm readme:shots` takes the pictures of the README (e2e/readme.shots.ts) in place of the suite.
const README_SHOTS = (process.env.README_SHOTS ?? '') !== ''

export default defineConfig({
  testDir: './e2e',
  testMatch: README_SHOTS ? '**/readme.shots.ts' : '**/*.test.ts',
  // The Migrate page is not shipped for now (the route and the sidebar link are commented out),
  // so the suite that drives it is left out. Delete this line when the page comes back.
  testIgnore: '**/migrate.test.ts',
  // The editor autosaves to disk and the grid writes to the database: the tests share one
  // server and one workspace, so they run one at a time.
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  reporter: CI ? 'github' : 'list',
  outputDir: './e2e/.results',
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    viewport: { width: 1400, height: 900 },
    colorScheme: 'light',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node e2e/serve.ts',
    url: `${BASE_URL}/api/schema`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
