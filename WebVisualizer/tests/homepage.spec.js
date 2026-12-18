import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const home = readFileSync(new URL('../../site/index.html', import.meta.url), 'utf8')
const demo = readFileSync(new URL('../../site/demo/index.html', import.meta.url), 'utf8')

test('the homepage links to the same ignored denial in the interactive demo', async ({ page }) => {
  await page.route('https://dprovenance.dev/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path !== '/' && path !== '/demo/') return route.abort()
    return route.fulfill({ contentType: 'text/html', body: path === '/' ? home : demo })
  })
  await page.goto('https://dprovenance.dev/')
  const comparison = page.getByRole('table')
  await expect(comparison.getByRole('cell', { name: 'approved' })).toHaveCount(2)
  await expect(comparison.getByRole('cell', { name: 'denied' })).toBeVisible()
  await page.getByRole('link', { name: 'Try the interactive demo' }).click()
  await expect(page.getByLabel('Workflow scenario')).toHaveValue('ignored-denial')
  await expect(page.locator('#outcome')).toHaveText('Release blocked')
})

test('both local quickstarts work on a narrow screen without clipboard permission', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.setContent(home)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await expect(page.getByRole('link', { name: 'Run locally' })).toHaveAttribute('href', '#start')
  for (const [sdk, command] of [['Python', 'dpk demo'], ['Swift', 'swift run StarterDemo']]) {
    await page.getByRole('button', { name: 'Copy ' + sdk + ' commands' }).click()
    await expect(page.getByText('Commands selected. Use Copy on your device.')).toBeVisible()
    expect(await page.evaluate(() => window.getSelection().toString())).toContain(command)
  }
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.locator('#run').click()
  await expect(page.locator('#reset')).toBeVisible()
  await page.locator('#reset').click()
  await expect(page.locator('#run')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
