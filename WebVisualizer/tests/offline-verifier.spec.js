import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = new URL('../../', import.meta.url)
const script = fileURLToPath(new URL('site/verify/dpk-verify.js', root))
const verifier = createRequire(import.meta.url)(script)
const fixture = name => fileURLToPath(new URL('docs/test-vectors/' + name + '.json', root))
const read = name => readFileSync(fixture(name))
const pack = read('proof-pack-v2')
const trace = read('attestation-v1')
// Pin the expected test signer independently of the submitted document.
const trustedKey = readFileSync(new URL('docs/test-vectors/proof-pack-v2.signer.sha256', root), 'utf8').trim()
const altered = (bytes, change) => {
  const doc = JSON.parse(bytes)
  change(doc)
  return Buffer.from(JSON.stringify(doc))
}

test('standalone verifier checks both SDKs, exact UInt64 and sorted, transitive edges', async () => {
  expect(await verifier.verify(trace)).toMatchObject({ eventCount: 5, trust: 'embedded-key-only' })
  const python = read('attestation-python-v1')
  const result = await verifier.verify(python)
  expect(result).toMatchObject({ eventCount: 2, edgeCount: 3, kind: 'attestation' })
  // Never round-trip the UInt64 fields through JSON.parse.
  const raw = python.toString()
  const edges = JSON.parse(raw).trace.edges
  const reversed = raw.replace(/"edges": \[[^\]]+\]/, '"edges":' + JSON.stringify(edges.reverse()))
  expect(reversed).not.toBe(raw)
  expect(await verifier.verify(Buffer.from(reversed))).toEqual(result)
  for (const replacement of ['18446744073709551614', '18446744073709551616', '-1']) {
    await expect(verifier.verify(Buffer.from(raw.replace('18446744073709551615', replacement)))).rejects.toThrow()
  }
})

test('all shared malformed-wire cases fail closed', async () => {
  const mutations = {
    uppercase_digest: d => { d.attestation.traceDigest = d.attestation.traceDigest.toUpperCase() },
    remove_edges: d => { delete d.trace.edges },
    null_edges: d => { d.trace.edges = null },
    object_edges: d => { d.trace.edges = {} },
    string_edges: d => { d.trace.edges = '' },
    null_events: d => { d.trace.events = null },
    event_schema_bool: d => { d.trace.events[0].schemaVersion = true },
    event_sequence_string: d => { d.trace.events[0].sequence = '0' },
    event_priority_bool: d => { d.trace.events[0].priority = true },
    event_timestamp_string: d => { d.trace.events[0].timestampUnixMicroseconds = '1' },
    envelope_version_bool: d => { d.attestation.version = true },
    envelope_eventcount_string: d => { d.attestation.eventCount = '5' },
    envelope_edgecount_bool: d => { d.attestation.edgeCount = false },
    envelope_issued_string: d => { d.attestation.issuedAtUnixMicroseconds = '1' },
  }
  for (const { mutation } of JSON.parse(read('attestation-malformed-v1')).cases) {
    await expect(verifier.verify(altered(trace, mutations[mutation]))).rejects.toThrow()
  }
})

test('rejects ambiguous JSON, wrong signatures, tampered events and invalid lineage', async () => {
  const bad = [
    [d => { d.attestation.issuedAtUnixMicroseconds++ }, /Signature mismatch/],
    [d => { d.attestation.signatureBase64 = 'MAA=' }, /DER/],
    [d => { d.attestation.publicKeyBase64 += ' ' }, /Base64/],
    [d => { d.attestation.keyID = '0'.repeat(64) }, /fingerprint/],
    [d => { d.trace.events[0].engineName += '!' }, /digest mismatch/],
    [d => { d.trace.events[0].spanID = '' }, /digest mismatch/],
    [d => { d.trace.events[0].payloadJSON = '{"x":1,"x":2}' }, /Duplicate JSON/],
    [d => { d.trace.events.reverse() }, /sequence/],
    [d => { d.trace.events[1].id = d.trace.events[0].id }, /Duplicate event/],
    [d => { d.trace.events[1].runID = d.trace.events[0].id }, /run or context/],
    [d => { d.externalTimestamp = {} }, /Timestamped/],
    [d => {
      d.trace.edges.push({sourceID: d.trace.runID, targetID: '00000000-0000-0000-0000-000000000000', type: 'informed'})
      d.attestation.edgeCount++
    }, /Disconnected/],
  ]
  for (const [change, error] of bad) {
    await expect(verifier.verify(altered(trace, change))).rejects.toThrow(error)
  }
  const duplicate = trace.toString().replace('"version"', '"versi\\u006fn":2,"version"')
  await expect(verifier.verify(Buffer.from(duplicate))).rejects.toThrow(/Duplicate JSON/)
  await expect(verifier.verify(Buffer.concat([trace, trace]))).rejects.toThrow(/Invalid JSON/)
  await expect(verifier.verify(Buffer.from([0xff]))).rejects.toThrow(/UTF-8/)
  await expect(verifier.verify(Buffer.alloc(verifier.maxBytes + 1))).rejects.toThrow(/8 MiB/)
})

test('proof packs require exact signed role, digest, signature and caller-selected trust', async () => {
  const result = await verifier.verify(pack, { trustedKey })
  expect(result).toMatchObject({ kind: 'proof-pack', trust: 'pinned-key', keyID: trustedKey,
    artifacts: [{ eventIndex: 1, role: 'claim-proof-report' }] })
  const sameBytes = altered(pack, d => {
    const artifact = d.artifacts[0]
    artifact.content = Buffer.from(artifact.content).toString('base64')
    artifact.encoding = 'base64'
    artifact.mediaType = 'application/octet-stream'
  })
  expect(await verifier.verify(sameBytes, { trustedKey })).toEqual(result)
  await expect(verifier.verify(pack, { trustedKey: '0'.repeat(64) })).rejects.toThrow(/Signer/)
  await expect(verifier.verify(pack, { trustedKey: '' })).rejects.toThrow(/Invalid trusted/)
  await expect(verifier.verify(trace, { expected: 'proof-pack' })).rejects.toThrow(/document type/)
  await expect(verifier.verify(read('proof-pack-v1'))).rejects.toThrow(/v2/)
  const bad = [
    [d => { d.proofPackVersion = 1 }, /v2/],
    [d => { d.artifacts = [] }, /at least one/],
    [d => { d.artifacts[0].content += '.' }, /Artifact digest/],
    [d => { d.artifacts[0].role = 'replacement' }, /not bound/],
    [d => { d.artifacts.push({...d.artifacts[0], content: 'x'}) }, /Artifact digest/],
    [d => { d.attestation.attestation.issuedAtUnixMicroseconds++ }, /Signature mismatch/],
  ]
  for (const [change, error] of bad) {
    await expect(verifier.verify(altered(pack, change))).rejects.toThrow(error)
  }
})

test('CLI requires explicit policy and returns predictable exit codes', () => {
  function run(...args) {
    return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  }
  const good = run('--proof-pack', '--trusted-key=' + trustedKey, fixture('proof-pack-v2'))
  expect(good.status).toBe(0)
  expect(JSON.parse(good.stdout).trust).toBe('pinned-key')
  expect(good.stdout).not.toContain('payloadJSON')
  expect(run('--attestation', '--integrity-only', fixture('attestation-v1')).status).toBe(0)
  expect(run('--proof-pack', '--integrity-only', fixture('attestation-v1')).status).toBe(1)
  expect(run('--proof-pack', '--trusted-key=' + '0'.repeat(64), fixture('proof-pack-v2')).status).toBe(1)
  expect(run('--proof-pack', fixture('proof-pack-v2')).status).toBe(2)
})

test('the browser verifies locally, invalidates stale results and distinguishes pinning', async ({ page }) => {
  const origin = 'https://dprovenance.dev/verify/'
  const requests = []
  await page.route('**/*', route => {
    const url = route.request().url()
    requests.push(url)
    if (url === origin) return route.fulfill({ path: fileURLToPath(new URL('site/verify/index.html', root)) })
    if (url === origin + 'dpk-verify.js') return route.fulfill({ path: script })
    return route.abort()
  })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(origin)
  expect(JSON.parse(await page.locator('#fixture').textContent())).toEqual(JSON.parse(pack))
  await page.getByText('Try a signed sample').click()
  await expect(page.getByRole('status')).toContainText('signer unconfirmed')
  await page.getByText('Change one byte').click()
  await expect(page.getByRole('status')).toContainText('Artifact digest mismatch')
  await expect(page.locator('#report')).toBeHidden()
  await page.locator('#file').setInputFiles(fixture('proof-pack-v2'))
  await expect(page.locator('#sample-tag')).toBeHidden()
  await expect(page.getByRole('status')).toContainText('signer unconfirmed')
  await page.locator('#pin').fill(trustedKey)
  await expect(page.locator('#report')).toBeHidden()
  await page.locator('#run').click()
  await expect(page.getByRole('status')).toContainText('Trusted key matched')
  const download = page.waitForEvent('download')
  await page.locator('#report').click()
  const report = JSON.parse(readFileSync(await (await download).path()))
  expect(report).toMatchObject({valid: true, sample: false, trust: 'pinned-key'})
  expect(JSON.stringify(report)).not.toContain('supported')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.locator('#pin').fill('0'.repeat(64))
  await page.locator('#run').click()
  await expect(page.getByRole('status')).toContainText('does not match')
  await expect(page.locator('#facts')).toBeEmpty()
  await page.locator('#clear').click()
  await expect(page.locator('#pin')).toHaveValue('')
  await expect(page.locator('#run')).toBeDisabled()
  expect(requests).toEqual([origin, origin + 'dpk-verify.js'])
})
