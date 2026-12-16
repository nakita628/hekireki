// The pictures of Studio the README shows, taken from the built Studio on the e2e workspace:
// `pnpm readme:shots` writes them into assets/img at the root of the repository. A still is a
// screenshot; a GIF is the page's video, which needs `ffmpeg` on the PATH to become one.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
// A recording stays on what the page shows for a moment: footage to read, not a wait for the page.
import { setTimeout as hold } from 'node:timers/promises'

import { expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'

import { BASE_URL, E2E_DIR } from './workspace.js'

const IMAGES = path.join(E2E_DIR, '../../../assets/img')
const VIEWPORT = { width: 1400, height: 900 } as const
// A key at a time, slowly enough to be followed in the GIF.
const TYPING = { delay: 45 } as const

function imagePath(name: string) {
  mkdirSync(IMAGES, { recursive: true })
  return path.join(IMAGES, name)
}

/**
 * Records what `drive` does on a page of its own, and writes it as a GIF: the video Playwright
 * keeps is whole once its context is closed, and `ffmpeg` gives it a palette of its own colours.
 */
async function record(browser: Browser, name: string, drive: (page: Page) => Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hekireki-shots-'))
  const context = await browser.newContext({
    baseURL: BASE_URL,
    viewport: VIEWPORT,
    colorScheme: 'light',
    recordVideo: { dir, size: VIEWPORT },
  })
  const page = await context.newPage()
  await drive(page)
  await context.close()
  const video = await page.video()?.path()
  if (video === undefined) throw new Error('the page was not recorded')
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    video,
    '-vf',
    'fps=8,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer',
    imagePath(name),
  ])
  rmSync(dir, { recursive: true, force: true })
}

test('the rows of a model', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  await expect(page.getByText('1–3 of 3 rows')).toBeVisible()
  await page.screenshot({ path: imagePath('studio-data.png'), animations: 'disabled' })
})

test('the Prisma schema beside its ER diagram', async ({ page }) => {
  await page.goto('/prisma')
  await expect(page.locator('.monaco-editor .view-line').first()).toBeVisible()
  await expect(page.locator('.react-flow__node')).toHaveCount(3)
  await page.screenshot({ path: imagePath('studio-prisma-schema.png'), animations: 'disabled' })
})

test('the docs of the models', async ({ page }) => {
  await page.goto('/docs')
  await expect(page.locator('article')).toContainText('User')
  await page.screenshot({ path: imagePath('studio-docs.png'), animations: 'disabled' })
})

test('a statement typed and run on the SQL page', async ({ browser }) => {
  await record(browser, 'studio-sql.gif', async (page) => {
    await page.goto('/sql')
    await expect(page.getByRole('heading', { level: 1, name: 'SQL' })).toBeVisible()
    await page.locator('.cm-content').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(
      'SELECT u.email, p.title FROM "User" u LEFT JOIN "Post" p ON p."authorId" = u.id',
      TYPING,
    )
    await expect(page.getByText('2 tables touched · the columns read are marked')).toBeVisible()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(page.getByRole('grid').first()).toContainText('ada@example.com')
    await hold(2000)
  })
})

test('a call typed and run on the Prisma Client page', async ({ browser }) => {
  await record(browser, 'studio-prisma-client.gif', async (page) => {
    await page.goto('/client')
    await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
    await page.locator('.monaco-editor').first().getByRole('textbox').focus()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Delete')
    await page.keyboard.type('prisma.user.findMany({ where: { role: "VIEWER" } })', TYPING)
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.getByRole('grid', { name: 'Rows' })).toContainText('bob@example.com')
    await hold(1500)
    await page.getByRole('tab', { name: /^SQL · 1$/u }).click()
    await hold(2000)
  })
})
