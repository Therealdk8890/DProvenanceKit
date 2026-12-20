import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const site = new URL('../../site/', import.meta.url)
const path = '/demo/evoscientist/'
const kit = 'DPK-EvoScientist.zip'

test('EvoScientist demo shows how the grading policy and verdict affect the same report', async ({ page }) => {
  await page.route('https://dprovenance.dev/**', route => {
    const url = new URL(route.request().url()).pathname
    if (!['/', path, path + kit].includes(url)) return route.abort()
    const file = url.slice(1) + (url.endsWith('/') ? 'index.html' : '')
    return route.fulfill({
      contentType: url.endsWith('.zip') ? 'application/zip' : 'text/html; charset=utf-8',
      body: readFileSync(new URL(file, site)),
    })
  })
  await page.goto('https://dprovenance.dev/')
  await page.getByRole('link', { name: 'Try the EvoScientist demo' }).click()
  await expect(page).toHaveURL('https://dprovenance.dev' + path)
  await page.locator('summary').click()
  const traces = {}
  for (const id of ['skip', 'graded', 'timer', 'off', 'error', 'revised', 'limit', 'lost']) {
    await page.locator('[data-case="' + id + '"]').click()
    await expect(page.locator('#answer')).toHaveText('In Batch A, 18 of 20 trials passed (90%).')
    await expect(page.locator('#text')).toHaveText('PASS')
    const blocked = ['skip', 'error', 'limit', 'lost'].includes(id)
    await expect(page.locator('#verdict')).toHaveText(blocked ? 'BLOCK' : 'PASS')
    await expect(page.locator('#names')).toHaveText(['skip', 'lost'].includes(id) ? 'BLOCK' : 'PASS')
    traces[id] = JSON.parse(await page.locator('#trace').textContent())
    expect(traces[id].case).toBe(id)
  }
  expect(traces.skip.observed).toEqual(traces.off.observed)
  expect(traces.skip.policy).toBe('required')
  expect(traces.off.policy).toBe('off')
  expect(traces.revised.passes.map(p => p.result)).toEqual(['needs_revision', 'satisfied'])
  await page.setViewportSize({ width: 320, height: 720 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download Python kit' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe(kit)
  expect(file.url()).toBe('https://dprovenance.dev' + path + kit)
  expect(readFileSync(new URL(path.slice(1) + kit, site)).readUInt32LE(0)).toBe(0x04034b50)
})
