import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const site = new URL('../../site/', import.meta.url)
const path = '/demo/gpt-researcher/'
const kit = 'DPK-GPT-Researcher.zip'

test('GPT Researcher demo distinguishes fallback from a bypass and offers the kit', async ({ page }) => {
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
  await page.getByRole('link', { name: 'Try the GPT Researcher demo' }).click()
  await expect(page).toHaveURL('https://dprovenance.dev' + path)
  await page.locator('summary').click()
  for (const id of ['skip', 'fallback', 'jev', 'keyless', 'small', 'none']) {
    await page.locator('#' + id).click()
    await expect(page.locator('#answer')).toHaveText('North Pier reopens on 14 May.')
    await expect(page.locator('#verdict')).toHaveText(id === 'skip' ? 'BLOCK' : 'PASS')
    const trace = JSON.parse(await page.locator('#trace').textContent())
    expect(trace.case).toBe(id)
    expect(trace.events.some(e => e.step === 'filter_context')).toBe(['fallback', 'jev', 'keyless'].includes(id))
    if (id === 'fallback') await expect(page.locator('#engine')).toHaveText('BM25')
    if (id === 'skip') expect(trace.changes).toEqual({ removed: 1 })
  }
  await page.setViewportSize({ width: 320, height: 720 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download Python kit' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe(kit)
  expect(file.url()).toBe('https://dprovenance.dev' + path + kit)
  const archive = readFileSync(new URL('demo/gpt-researcher/' + kit, site))
  expect(archive.readUInt32LE(0)).toBe(0x04034b50) // ZIP local file header
})
