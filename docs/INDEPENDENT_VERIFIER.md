# Verify signed evidence without an SDK

A reviewer can check an exported trace or proof pack with [one JavaScript file](../site/verify/dpk-verify.js). This reader reconstructs the signed bytes independently of the Swift and Python implementations. It uses Web Crypto for SHA-256 and P-256 verification and has no third-party dependencies. The browser and Node.js entry points share that one implementation.

This is a separate implementation maintained in the same project. It has not undergone an external security audit.

## Check a file in a browser

1. From a trusted checkout, keep `site/verify/index.html` and `site/verify/dpk-verify.js` together. Open the HTML in a current browser with Web Crypto enabled. You can disconnect from the network before opening the files.
2. Select **Try a signed sample**. The sample has a valid signature. Its signer remains unconfirmed until you supply a trusted key ID. Select **Change one byte** to see the artifact digest check fail.
3. Select **Clear**, enter the expected key ID from a separate trusted channel and choose your JSON file. Changing the key clears the previous result. Select **Verify locally** to check again.
4. Check the document type and the expected run, artifact digests and roles. **Save verification result** exports an unsigned JSON summary with identifiers and artifact metadata. Review it before sharing. The original evidence is still needed for independent verification.

The page reads the selected file in memory. It has no upload endpoint, analytics, remote dependencies or browser storage. The evidence can contain plaintext prompts and artifacts. For sensitive data use a reviewed offline copy on a trusted device.

## Check a file from a terminal

Use Node.js 22 or newer. From the repository root, try the published fixture with its separately stored **test-only** key ID. The pin file contains the SHA-256 fingerprint of the sample’s public key. For real evidence, supply a fingerprint from your own trusted source.

```sh
node site/verify/dpk-verify.js --proof-pack \
  --trusted-key="$(cat docs/test-vectors/proof-pack-v2.signer.sha256)" \
  docs/test-vectors/proof-pack-v2.json
```

Expect `valid: true`, `trust: "pinned-key"` and one artifact bound to event index 1 (the second event). To inspect an attestation without asserting signer identity, use the explicit integrity-only option.

```sh
node site/verify/dpk-verify.js --attestation --integrity-only docs/test-vectors/attestation-v1.json
```

For CI, supply a protected fingerprint and require the expected document type. This prevents an unwrapped trace from passing a job that requires artifacts.

```sh
node site/verify/dpk-verify.js --proof-pack --trusted-key="${DPK_TRUSTED_KEY}" pack.json
```

Use the arguments in the order shown. The CLI writes one JSON result to stdout on success or an error to stderr. Exit codes are 0 for a successful check under the selected policy, 1 for invalid, unsupported or unreadable evidence and 2 for incorrect arguments. An empty or malformed pin fails. A fingerprint is exactly 64 lowercase hex characters.

## Trust and coverage

- **Embedded key only.** A valid signature establishes internal integrity under the included public key. Anyone can generate a new key and sign replacement evidence. Never copy the fingerprint from the file being assessed into a trust policy.
- **Pinned key.** A matching independently obtained SHA-256 fingerprint identifies the expected P-256 public key. Protect the verifier itself and the source of allowed fingerprints. Establish key ownership, rotation and revocation separately.
- **Trace.** The verifier checks run and context consistency, event order, identifiers, payload JSON, counts and connected lineage. It hashes the canonical trace, derives the key ID from the uncompressed public key and checks the signature on the domain-separated envelope. See [trace attestation](ATTESTATION.md).
- **Proof pack.** For each supplied artifact, the verifier hashes its decoded bytes and requires the digest and exact role together in a signed payload object. An attacker can omit an artifact when other valid artifacts remain, duplicate entries or change the informational media type. Enforce your expected artifact list separately. See [proof pack semantics](PROOF_PACK.md).
- **Limits.** Integrity cannot establish the truth of a claim, capture completeness, trusted time, permissions, compliance or freshness. Check the expected run ID and digest to guard against replay. A signed trace may truthfully record an incorrect decision.

## Supported profile

This reader accepts UTF-8 JSON up to 8 MiB with a maximum nesting depth of 64. It supports DPK-BINARY-V1 trace attestations using P256-SHA256 and role-bound proof packs v2. Sequence numbers retain all 64 bits. The signed payload text is hashed exactly as recorded. Parsing it for artifact bindings never rewrites those bytes.

The reader rejects ambiguous or unsupported inputs, including duplicate JSON keys, unpaired surrogates, unknown document fields, noncanonical Base64, v1 proof packs and attached external timestamps. Reissue legacy packs with role bindings. Use the dedicated macOS timestamp verifier for RFC 3161 evidence. A rejection can indicate an unsupported format as well as tampering.

## Reproduce the checks

With the WebVisualizer development dependencies and Playwright Chromium installed, run the verifier tests from `WebVisualizer/`.

```sh
npm run test:smoke -- tests/offline-verifier.spec.js
```

The tests use the shared Swift fixtures and malformed-input cases in [test-vectors](test-vectors/). The [Python fixture](test-vectors/attestation-python-v1.json) was signed and checked with DProvenanceKitPython 0.11.0 using a throwaway software key. It covers Unicode, absent versus empty span values, a transitive edge, unsorted edges and UInt64 sequence values beyond JavaScript's safe integer range. No private key is included.
