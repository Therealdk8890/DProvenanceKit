import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Exercise the standalone Pages demo without starting an SDK or loading the Explorer.
const html = readFileSync(new URL('../../site/demo/index.html', import.meta.url), 'utf8')

test('the ignored denial is only visible in the decision recording', async ({ page }) => {
  await page.setContent(html)
  await expect(page.getByText('approved', { exact: true })).toHaveCount(3)
  await expect(page.getByRole('status').first()).toContainText('Release blocked')
  await page.getByRole('button', { name: 'Show tool calls' }).click()
  await expect(page.getByText('Gate passed · Regression missed')).toBeVisible()
  await page.getByRole('button', { name: 'Run locally' }).click()
  await expect(page.getByRole('dialog')).toContainText('langchain-adapter-ignored-denial')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show decisions' }).click()
  await expect(page.getByText('Release blocked')).toBeVisible()
})

test('scenario and policy changes update the verdict on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.setContent(html)
  const scenario = page.getByLabel('Workflow scenario')
  await scenario.selectOption('double-approve')
  await expect(page.locator('.row').last().locator('.step')).toHaveCount(4)
  await page.getByLabel('Gate policy').selectOption('severity_only')
  await expect(page.getByText('Gate passed · Regression missed')).toBeVisible()
  await page.getByRole('button', { name: 'Try strict gate' }).click()
  await expect(page.getByText('Release blocked')).toBeVisible()
  await scenario.selectOption('extra-log')
  await page.getByRole('button', { name: 'Tool calls', exact: true }).click()
  await expect(page.getByText('Gate blocked · False alarm')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Replay traces' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

// Optional local comparison against a fresh, two-framework decision_pilot report.
// The report stays outside site/ and never goes into the browser.
test('displayed outcomes match both Python adapters', async ({ page }) => {
  test.skip(!process.env.DPK_PILOT_REPORT, 'Requires a freshly captured synthetic report')
  const report = JSON.parse(readFileSync(process.env.DPK_PILOT_REPORT, 'utf8'))
  expect(report.source).toBe('synthetic')
  await page.setContent(html)
  const cases = await page.locator('#scenario option').evaluateAll(opts => opts.map(o => o.value))
  expect(cases.length).toBe(7)
  for (const scenario of cases) {
    await page.selectOption('#scenario', scenario)
    for (const mode of ['adapter', 'decisions']) {
      await page.locator(`[data-mode="${mode}"]`).click()
      for (const policy of ['strict', 'severity_only']) {
        await page.selectOption('#policy', policy)
        const matches = report.cases.filter(c =>
          c.scenario === scenario && c.workflow === 'approval-' + mode)
        expect(matches.map(c => c.framework).sort()).toEqual(['langchain', 'openai-agents'])
        for (const row of matches) {
          const title = {
            tp: 'Release blocked', tn: 'Gate passed',
            fp: 'Gate blocked · False alarm', fn: 'Gate passed · Regression missed',
          }[row[policy].cell]
          await expect(page.locator('#outcome')).toHaveText(title)
        }
      }
    }
  }
})
