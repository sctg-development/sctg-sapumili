// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { defineConfig, devices } from '@playwright/test'

/**
 * Tests in a real browser, on the site as it will be published.
 *
 * They need the demonstration documents: run `demo/build.sh`, then `npm run build`.
 */
export default defineConfig({
  testDir: 'e2e',
  // Opening a plan compiles several megabytes of code on slow CI machines.
  timeout: 45_000,
  expect: { timeout: 20_000 },
  // The viewers use the graphics card, or its slow emulation: avoid overloading it.
  workers: 3,
  fullyParallel: true,
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
})
