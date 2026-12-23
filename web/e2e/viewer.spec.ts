// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Opens each format of the demonstration, as a reader would do. */
import { expect, test as base, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/** Public test key. It only opens invented documents. */
// Read when the file is loaded: a missing key gives a clear error before any test.
const key = readFileSync(new URL('../../demo/test-key.txt', import.meta.url), 'utf8')
  .split('\n')
  .find((line) => line.startsWith('AGE-SECRET-KEY-'))!

/** Requests and errors that must make any test fail. */
const test = base.extend<{ problems: string[] }>({
  problems: [async ({ page, baseURL }, use) => {
    // Collected and checked at the end, so that one run reports every problem.
    const problems: string[] = []
    page.on('request', (request) => {
      // `blob:` and `data:` addresses stay inside the browser.
      const url = request.url()
      if (/^(https?|wss?):/.test(url) && !url.startsWith(baseURL!)) problems.push(`external request: ${url}`)
    })
    page.on('response', (response) => {
      if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`)
      // The server answers with the home page when a file is missing, like the real host.
      // Only pages may be HTML: for a font or a worker, it means that the file is absent.
      const isPage = response.request().resourceType() === 'document'
      if (!isPage && response.headers()['content-type']?.includes('text/html')) problems.push(`missing: ${response.url()}`)
    })
    page.on('pageerror', (error) => problems.push(`error: ${error.message}`))
    await use(problems)
    expect(problems).toEqual([])
  // Applied to every test, including those written later by someone in a hurry.
  }, { auto: true }],
})

/** Signs in with the key of the demonstration. */
async function signIn(page: Page) {
  await page.goto('')
  await page.getByLabel('Private Key').fill(key)
  await page.getByRole('button', { name: 'Sign In' }).click()
  // The window must be gone before the next click, which it would intercept.
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/** Opens a section from the menu, then a document from the tree. */
async function openDocument(page: Page, section: string, file: string) {
  await signIn(page)
  // By role and name, as a reader finds them: class names may change freely.
  await page.getByRole('navigation').getByRole('link', { name: section }).click()
  await page.getByRole('button', { name: file }).click()
}

test('nothing is listed without a key', async ({ page }) => {
  await page.goto('')
  await expect(page.getByRole('dialog')).toBeVisible()
  // Section names are confidential, and could reveal what a project is about.
  await expect(page.locator('body')).not.toContainText('Manuals')
})

test('pdf, and change of language', async ({ page }) => {
  await openDocument(page, 'Manuals', 'guide.pdf')
  const frame = page.locator('iframe[title="guide.pdf"]')
  await expect(frame).toBeVisible()
  const first = await frame.getAttribute('src')
  // The same document must be opened again, in the other language.
  await page.getByRole('group').getByRole('button', { name: 'FR' }).click()
  await expect(frame).not.toHaveAttribute('src', first!)
})

test('dxf plan', async ({ page }) => {
  await openDocument(page, 'Plans', 'flange.dxf')
  const cad = page.frameLocator('iframe[title="flange.dxf"]')
  // The drawing is a picture: its content cannot be read, only its presence.
  await expect(cad.locator('canvas').first()).toBeVisible()
  // Leaves time for the fonts, so that a missing one is caught by the checks above.
  await page.waitForTimeout(4000)
  // Kept for a visual check, since the test cannot tell a good drawing from a bad one.
  await page.screenshot({ path: 'test-results/dxf.png' })
})

test('source code, and go to definition', async ({ page }) => {
  await openDocument(page, 'Source code', 'pump.cpp')
  await page.getByText('currentSpeed').first().waitFor()
  // Puts the cursor on the word: the editor draws whole lines, not one element per word.
  await page.getByText('void Pump::start').click({ position: { x: 45, y: 8 } })
  // `Pump` is defined in the other file, so the viewer must open it.
  await page.keyboard.press('F12')
  await expect(page.getByText('#pragma')).toBeVisible()
  // More than one style on a line proves that the grammar was found and loaded.
  await expect(page.locator('.view-line .mtk6, .view-line .mtk8').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/code.png' })
})

test('gerber board', async ({ page }) => {
  await openDocument(page, 'Electronics', 'demo.gerber.zip')
  // One of the few formats drawn as vectors, hence a real element to look for.
  await expect(page.locator('main svg[viewBox]').first()).toBeVisible()
  await page.waitForTimeout(2000)
  await page.screenshot({ path: 'test-results/gerber.png' })
})

test('spreadsheet', async ({ page }) => {
  await openDocument(page, 'Electronics', 'parts.xlsx')
  // The last row proves that the whole sheet was read.
  await expect(page.getByRole('cell', { name: 'Screw M4' })).toBeVisible()
  await page.screenshot({ path: 'test-results/xlsx.png' })
})

test('the demonstration opens in one click', async ({ page }) => {
  await page.goto('')
  await page.getByRole('button', { name: 'Open the demonstration' }).click()
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Source code' })).toBeVisible()
})

test('every supported language has its colours', async ({ page }) => {
  await openDocument(page, 'Source code', 'pump.h')
  // One file per grammar. A missing grammar shows plain text without any error.
  for (const file of ['valve.c', 'tank.rs', 'moisture.ts', 'MoistureGauge.tsx', 'schedule.js',
    'WaterButton.jsx', 'garden.yaml', 'garden.toml', 'garden.json', 'garden.html', 'garden.xml']) {
    await page.getByRole('button', { name: file }).click()
    await expect(page.locator('main').getByText(file, { exact: true })).toHaveCount(2)
    // `mtk1` is the style of plain text: anything else comes from a grammar.
    await expect(page.locator('.view-line span[class^="mtk"]:not(.mtk1)').first()).toBeVisible()
  }
})

test('the site takes the presentation of the project', async ({ page }) => {
  await page.goto('')
  // Read before the sign-in: the title is public.
  await expect(page).toHaveTitle('Demonstration garden')
  await signIn(page)
  await page.getByRole('button', { name: 'FR', exact: true }).click()
  await expect(page).toHaveTitle('Jardin de démonstration')
  // The titles come from the encrypted list, the text from a Markdown file.
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Électronique' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voir le projet sur GitHub' })).toBeVisible()
})
