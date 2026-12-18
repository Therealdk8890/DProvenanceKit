// SPDX-License-Identifier: Apache-2.0
// Standalone reader for DPK-BINARY-V1. No SDK, network or signing code.
'use strict'

const DPKVerifier = (() => {
  const maxBytes = 8 * 1024 * 1024
  const encoder = new TextEncoder()
  const hex64 = /^[0-9a-f]{64}$/
  const types = new Set(['derivedFrom', 'influencedBy', 'generatedFrom', 'verifiedBy', 'correctedBy', 'informed'])

  class Invalid extends Error {}
  function check(ok, message) {
    if (!ok) throw new Invalid(message)
  }

  // JSON.parse alone discards duplicate keys and rounds 64-bit numbers. Read each
  // token once, using the platform decoder for escapes and BigInt for wire integers.
  function parse(text, payload = false) {
    const tokens = /[ \r\n\t]*("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[\[\]{},:])/y
    const error = payload ? 'Invalid event payload JSON.' : 'Invalid JSON document.'
    function next() {
      const match = tokens.exec(text)
      check(match, error)
      return match[1]
    }
    function string(token) {
      check(token[0] === '"', error)
      const result = JSON.parse(token)
      check(!/[\uD800-\uDFFF]/u.test(result), 'Unpaired Unicode surrogate.')
      return result
    }
    function value(token, depth) {
      check(depth <= 64, 'JSON nesting limit exceeded.')
      if (token === '{' || token === '[') {
        const object = token === '{'
        const end = object ? '}' : ']'
        const out = object ? Object.create(null) : []
        let item = next()
        if (item === end) return out
        while (true) {
          if (object) {
            const key = string(item)
            check(!Object.hasOwn(out, key), 'Duplicate JSON member.')
            check(next() === ':', error)
            out[key] = value(next(), depth + 1)
          } else {
            out.push(value(item, depth + 1))
          }
          const sep = next()
          if (sep === end) return out
          check(sep === ',', error)
          item = next()
        }
      }
      if (token[0] === '"') return string(token)
      if (['true', 'false', 'null'].includes(token)) return JSON.parse(token)
      check(/^-?\d/.test(token), error)
      // Payload numbers are never re-encoded or used for role binding.
      if (payload) return Number(token)
      check(token.length <= 21 && /^-?\d+$/.test(token), 'Expected a 64-bit integer.')
      return BigInt(token)
    }
    const result = value(next(), 0)
    check(/^[ \r\n\t]*$/.test(text.slice(tokens.lastIndex)), error)
    return result
  }

  function fields(obj, required, optional = []) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj), 'Expected a JSON object.')
    for (const name of required) check(Object.hasOwn(obj, name), 'Missing field ' + name + '.')
    for (const name of Object.keys(obj)) {
      check(required.includes(name) || optional.includes(name), 'Unexpected document field.')
    }
  }

  function uuid(id) {
    check(typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id), 'Malformed UUID.')
    return id.toLowerCase()
  }

  // Exactly the length-prefixed, big-endian encoding specified by DPK-BINARY-V1.
  class Writer {
    constructor() {
      this.buffer = new Uint8Array(1024)
      this.used = 0
    }
    append(bytes) {
      const size = this.used + bytes.length
      if (size > this.buffer.length) {
        const larger = new Uint8Array(Math.max(size, 2 * this.buffer.length))
        larger.set(this.buffer)
        this.buffer = larger
      }
      this.buffer.set(bytes, this.used)
      this.used = size
    }
    integer(n, unsigned = false) {
      check(typeof n === 'bigint' && (unsigned ? BigInt.asUintN(64, n) : BigInt.asIntN(64, n)) === n,
        'Integer missing or out of range.')
      const bytes = new Uint8Array(8)
      new DataView(bytes.buffer).setBigUint64(0, n, false)
      this.append(bytes)
    }
    id(value) {
      this.append(Uint8Array.from(uuid(value).replaceAll('-', '').match(/../g), x => parseInt(x, 16)))
    }
    text(value) {
      check(typeof value === 'string', 'Expected a string field.')
      const bytes = encoder.encode(value)
      this.integer(BigInt(bytes.length), true)
      this.append(bytes)
    }
    optional(value) {
      this.append([value == null ? 0 : 1])
      if (value != null) this.text(value)
    }
    bytes() { return this.buffer.subarray(0, this.used) }
  }

  function edgesOf(edges, ids) {
    const neighbors = new Map()
    const seen = new Set()
    function connect(a, b) {
      if (!neighbors.has(a)) neighbors.set(a, [])
      neighbors.get(a).push(b)
    }
    const ordered = edges.map(edge => {
      fields(edge, ['sourceID', 'targetID', 'type'])
      const a = uuid(edge.sourceID), b = uuid(edge.targetID)
      check(types.has(edge.type) && a !== b, 'Invalid lineage edge.')
      const key = a + b + edge.type
      check(!seen.has(key), 'Duplicate lineage edge.')
      seen.add(key)
      connect(a, b)
      connect(b, a)
      return { a, b, type: edge.type, key }
    })
    // A transitive upstream edge is valid if its component touches this run.
    const queue = [...ids]
    for (const id of queue) {
      for (const other of neighbors.get(id) || []) {
        if (!ids.has(other)) {
          ids.add(other)
          queue.push(other)
        }
      }
    }
    for (const id of neighbors.keys()) check(ids.has(id), 'Disconnected lineage edge.')
    return ordered.sort((x, y) => x.key < y.key ? -1 : x.key > y.key ? 1 : 0)
  }

  function indexBindings(value, index, bindings) {
    if (!value || typeof value !== 'object') return
    if (typeof value.role === 'string' && typeof value.sha256 === 'string' && hex64.test(value.sha256)) {
      const key = value.sha256 + value.role
      if (!bindings.has(key)) bindings.set(key, index)
    }
    for (const child of Object.values(value)) indexBindings(child, index, bindings)
  }

  function traceBytes(trace, bindings) {
    const w = new Writer()
    w.text('DPROVENANCEKIT-TRACE-ATTESTATION-V1')
    w.integer(1n)
    w.id(trace.runID)
    w.text(trace.contextID)
    w.integer(BigInt(trace.events.length), true)
    const ids = new Set()
    let previous = -1n
    trace.events.forEach((event, index) => {
      fields(event, ['id', 'runID', 'contextID', 'engineName', 'schemaVersion', 'sequence',
        'typeIdentifier', 'priority', 'payloadJSON', 'timestampUnixMicroseconds'], ['spanID', 'parentSpanID'])
      const id = uuid(event.id)
      check(!ids.has(id), 'Duplicate event ID.')
      ids.add(id)
      check(uuid(event.runID) === uuid(trace.runID) && event.contextID === trace.contextID,
        'Event belongs to a different run or context.')
      check(typeof event.sequence === 'bigint' && event.sequence > previous, 'Invalid event sequence.')
      previous = event.sequence
      w.integer(BigInt(index), true)
      w.id(id)
      w.id(event.runID)
      w.text(event.contextID)
      w.text(event.engineName)
      w.integer(event.schemaVersion)
      w.integer(event.sequence, true)
      w.optional(event.spanID)
      w.optional(event.parentSpanID)
      w.text(event.typeIdentifier)
      w.integer(event.priority)
      w.text(event.payloadJSON)
      w.integer(event.timestampUnixMicroseconds)
      indexBindings(parse(event.payloadJSON, true), index, bindings)
    })
    w.integer(BigInt(trace.edges.length), true)
    for (const edge of edgesOf(trace.edges, ids)) {
      w.id(edge.a)
      w.id(edge.b)
      w.text(edge.type)
    }
    return w.bytes()
  }

  function signedBytes(a) {
    const w = new Writer()
    w.text('DPROVENANCEKIT-ATTESTATION-SIGNATURE-V1')
    w.integer(a.version)
    w.text(a.algorithm)
    w.text(a.canonicalization)
    w.id(a.runID)
    w.text(a.contextID)
    w.integer(a.eventCount, true)
    w.integer(a.edgeCount, true)
    w.text(a.traceDigest)
    w.integer(a.issuedAtUnixMicroseconds)
    w.text(a.keyID)
    w.text(a.publicKeyBase64)
    return w.bytes()
  }

  function decode64(value) {
    check(typeof value === 'string', 'Expected Base64 text.')
    let raw
    try { raw = atob(value) } catch { throw new Invalid('Invalid Base64 data.') }
    check(btoa(raw) === value, 'Noncanonical Base64 data.')
    return Uint8Array.from(raw, c => c.charCodeAt(0))
  }

  // Web Crypto needs two fixed-width scalars. P-256 DER fits short lengths.
  function rawSignature(bytes) {
    const error = 'Malformed DER signature.'
    check(bytes.length >= 8 && bytes.length <= 72 && bytes[0] === 0x30 && bytes[1] === bytes.length - 2, error)
    const raw = new Uint8Array(64)
    let pos = 2
    for (const offset of [0, 32]) {
      check(bytes[pos++] === 2, error)
      const size = bytes[pos++]
      const end = pos + size
      check(size >= 1 && size <= 33 && end <= bytes.length && bytes[pos] < 128, error)
      if (bytes[pos] === 0) {
        check(size > 1 && bytes[pos + 1] >= 128, error)
        pos++
      }
      check(end - pos <= 32, error)
      raw.set(bytes.subarray(pos, end), offset + 32 - (end - pos))
      pos = end
    }
    check(pos === bytes.length, error)
    return raw
  }

  async function digest(bytes) {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
  }

  async function verifyTrace(doc, pin, bindings) {
    fields(doc, ['trace', 'attestation'], ['externalTimestamp'])
    check(doc.externalTimestamp == null, 'Timestamped evidence requires a separate RFC 3161 verifier.')
    const { trace, attestation: a } = doc
    fields(trace, ['runID', 'contextID', 'events', 'edges'])
    fields(a, ['version', 'algorithm', 'canonicalization', 'runID', 'contextID', 'eventCount',
      'edgeCount', 'traceDigest', 'issuedAtUnixMicroseconds', 'keyID', 'publicKeyBase64', 'signatureBase64'])
    check(a.version === 1n && a.algorithm === 'P256-SHA256' && a.canonicalization === 'DPK-BINARY-V1',
      'Unsupported attestation version, algorithm or encoding.')
    check(uuid(trace.runID) === uuid(a.runID) && trace.contextID === a.contextID, 'Run or context mismatch.')
    check(Array.isArray(trace.events) && Array.isArray(trace.edges), 'Missing event or edge array.')
    check(a.eventCount === BigInt(trace.events.length) && a.edgeCount === BigInt(trace.edges.length),
      'Event or edge count mismatch.')
    check(await digest(traceBytes(trace, bindings)) === a.traceDigest, 'Trace digest mismatch.')
    const keyBytes = decode64(a.publicKeyBase64)
    check(keyBytes.length === 65 && keyBytes[0] === 4, 'Expected an uncompressed P-256 public key.')
    check(await digest(keyBytes) === a.keyID, 'Public key fingerprint mismatch.')
    const signature = rawSignature(decode64(a.signatureBase64))
    const message = signedBytes(a)
    const subtle = globalThis.crypto.subtle
    let key
    try {
      key = await subtle.importKey('raw', keyBytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    } catch { throw new Invalid('Invalid P-256 public key.') }
    check(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, message), 'Signature mismatch.')
    if (pin !== null) check(pin === a.keyID, 'Signer does not match the trusted key ID.')
    return { keyID: a.keyID, traceDigest: a.traceDigest, runID: a.runID,
      eventCount: trace.events.length, edgeCount: trace.edges.length }
  }

  async function verify(input, { trustedKey = null, expected = 'auto' } = {}) {
    check(globalThis.crypto?.subtle, 'Web Crypto unavailable. Use a current browser or Node.js 22+.')
    check(input instanceof Uint8Array && input.length <= maxBytes, 'Expected up to 8 MiB of UTF-8 JSON.')
    check(trustedKey === null || (typeof trustedKey === 'string' && hex64.test(trustedKey)), 'Invalid trusted key ID.')
    let text
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(input) }
    catch { throw new Invalid('Invalid UTF-8 document.') }
    const doc = parse(text)
    check(doc && typeof doc === 'object' && !Array.isArray(doc), 'Expected a document object.')
    const pack = Object.hasOwn(doc, 'proofPackVersion')
    const kind = pack ? 'proof-pack' : 'attestation'
    check(expected === 'auto' || expected === kind, 'Unexpected document type.')
    if (pack) {
      fields(doc, ['proofPackVersion', 'attestation', 'artifacts'])
      check(doc.proofPackVersion === 2n, 'Only proof pack v2 is supported. A signed role is required.')
      check(Array.isArray(doc.artifacts) && doc.artifacts.length > 0, 'A proof pack needs at least one artifact.')
    }
    const bindings = new Map()
    const trace = await verifyTrace(pack ? doc.attestation : doc, trustedKey, bindings)
    const artifacts = []
    for (const item of pack ? doc.artifacts : []) {
      fields(item, ['role', 'sha256', 'encoding', 'mediaType', 'content'])
      check(typeof item.role === 'string' && item.role.length && typeof item.mediaType === 'string'
        && typeof item.content === 'string' && ['base64', 'utf8'].includes(item.encoding), 'Malformed artifact.')
      const bytes = item.encoding === 'base64' ? decode64(item.content) : encoder.encode(item.content)
      const sha256 = await digest(bytes)
      check(sha256 === item.sha256, 'Artifact digest mismatch.')
      const eventIndex = bindings.get(sha256 + item.role)
      check(eventIndex !== undefined, 'Artifact role and digest are not bound together in a signed event.')
      artifacts.push({ sha256, role: item.role, eventIndex })
    }
    return { kind, trust: trustedKey === null ? 'embedded-key-only' : 'pinned-key', ...trace, artifacts }
  }

  function reason(error) {
    return error instanceof Invalid ? error.message : 'Verification could not complete.'
  }
  return { verify, maxBytes, reason }
})()

// The same file can run as a local Node.js command. Require both the document
// type and trust policy so stripping the pack cannot satisfy a CI check.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = DPKVerifier
  if (require.main === module) {
    const fs = require('node:fs/promises')
    const usage = 'node dpk-verify.js (--attestation | --proof-pack) (--trusted-key=HEX | --integrity-only) FILE'
    async function main(args) {
      if (args.length === 1 && args[0] === '--help') {
        console.log(usage)
        return
      }
      const [type, policy, path] = args
      if (args.length !== 3 || !['--attestation', '--proof-pack'].includes(type) ||
          (policy !== '--integrity-only' && !/^--trusted-key=[0-9a-f]{64}$/.test(policy))) {
        console.error(usage)
        process.exitCode = 2
        return
      }
      const file = await fs.open(path, 'r')
      try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.size > DPKVerifier.maxBytes) throw new Error()
        const bytes = Buffer.alloc(stat.size + 1)
        let size = 0
        while (size < bytes.length) {
          const { bytesRead } = await file.read(bytes, size, bytes.length - size, null)
          if (!bytesRead) break
          size += bytesRead
        }
        if (size !== stat.size) throw new Error()
        const trustedKey = policy === '--integrity-only' ? null : policy.slice('--trusted-key='.length)
        const result = await DPKVerifier.verify(bytes.subarray(0, size), { trustedKey, expected: type.slice(2) })
        console.log(JSON.stringify({ valid: true, ...result }))
      } finally {
        await file.close()
      }
    }
    main(process.argv.slice(2)).catch(error => {
      console.error(JSON.stringify({ valid: false, reason: DPKVerifier.reason(error) }))
      process.exitCode = 1
    })
  }
}
