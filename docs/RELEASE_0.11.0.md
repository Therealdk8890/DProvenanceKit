# DProvenanceKit 0.11.0 release record

Both SDKs have published 0.11.0. Distribution records checked on December 1, 2026.

| Distribution | Published (UTC) | Tagged commit |
|---|---|---|
| [Swift 0.11.0](https://github.com/Therealdk8890/DProvenanceKit/releases/tag/0.11.0) | November 22, 2026 | `e29670e16ec60eb9fdb5e9aa016bcbd92379f5f6` |
| [Python v0.11.0](https://github.com/Therealdk8890/DProvenanceKitPython/releases/tag/v0.11.0) | November 25, 2026 | `1b573bf684876cdf1416226d654d55d9dda91b1d` |

The Python Trusted Publishing workflow succeeded. PyPI lists the following SHA-256 digests. [Publishing run](https://github.com/Therealdk8890/DProvenanceKitPython/actions/runs/45554722337) · [PyPI files](https://pypi.org/project/dprovenancekit/0.11.0/#files)

| File | SHA-256 |
|---|---|
| `dprovenancekit-0.11.0-py3-none-any.whl` | `06e51796050a228c584a16e82ad38a3ccab5e6cb8d54b2c384e61b096e888ea1` |
| `dprovenancekit-0.11.0.tar.gz` | `b9cc3449e8f5f7dfad5e1bfeb4f72df86c12c56269decf1f19268f7e58d4855f` |

## Release scope

The full list is in [CHANGELOG.md](../CHANGELOG.md#0110---2026-11-22). In summary,
since 0.10.0:

- **Xcode 27 / OS 27 SDK fix.** DProvenanceFoundationModels no longer matches
  `Transcript.Segment.custom`, a beta-only case Apple removed before release, so Xcode 27
  consumers build again. CI now compiles the Foundation Models targets on Xcode 27.
- **`DPKGateVerdict` OTel attributes** (DProvenanceOTel): gate verdicts as `dpk.gate.*`
  attributes plus the `gen_ai.evaluation.result` event, pinned by the shared
  `otel_verdict_attributes.json` conformance vector.
- **OTLP `arrayValue`** support via `OTLPAnyValue.array` and
  `OTLPKeyValue.stringArray(_:_:)`.
- **Proof-pack role-binding security fixes.** A v1 pack whose signed trace records the
  artifact digest beside a different role now fails with
  `ProofPackVerificationFailure.artifactRoleMismatch(index:)`; role and digest matching
  is byte-exact UTF-8, matching the Python verifier.
- **Cleartext-credential refusal (default change).** Cloud and OTLP exporters refuse to
  send credentials over plain `http` to non-loopback hosts.
- **Data-integrity and CLI fixes**, including corrupt edge rows surfacing as
  `TraceError.corruptEdgeRow`, refusing newer SQLite schema versions, bounded pending
  lineage edges, `RawTraceStore` UTF-8 handling, terminal-control escaping in
  `dpk verify` output and `dpk verify --out` without `--certificate` exiting 2.

## Source and behavior changes

- **Default change:** `CloudTraceStore`, `CloudWriter` and `OTLPHTTPExporter` refuse to
  send credentials over plain `http` to a non-loopback host
  (`CloudTraceStoreError.insecureEndpoint`, `OTelExportError.insecureEndpoint`). `https`
  and loopback are unaffected. Opt out per instance with `allowInsecureTransport: true`.
- **New enum case `artifactRoleMismatch`:** exhaustive `switch` statements over
  `ProofPackVerificationFailure` without a `default` must handle it. Genuine v1 packs
  whose traces record no role still verify as value-presence-only;
  `requireRoleBinding` still defaults to `false`.
- Other new enum cases (`OTLPAnyValue.array`, `CloudTraceStoreError.insecureEndpoint`,
  `OTelExportError.insecureEndpoint`, `TraceError.corruptEdgeRow`,
  `SQLiteError.unsupportedSchemaVersion`) affect exhaustive `switch` statements in the
  same way. New parameters and properties are defaulted.
- Behavior changes in `SQLiteTraceStore` (corrupt edge rows throw; newer schema versions
  are refused) and `dpk verify --out` are listed in the changelog.

Frozen Trace Specification v1, profile hashes, DPK-BINARY-V1 and proof-pack formats are
unchanged. Recorded integrity and signatures do not establish truth, complete
observation or authority to execute.

## Validation

Run the release-surface guard and its negative self-test:

```bash
sh .github/scripts/check-release-surfaces.sh --self-test
sh .github/scripts/check-release-surfaces.sh
```

Confirm the vector-sync check passes against DProvenanceKitPython `main`, and run the
configured CI on macOS (Xcode 26.x) plus the Xcode 27 Foundation Models job, including:

```bash
swift build
swift test --enable-code-coverage
swift run DProvenanceKitCLI evaluate --gate
swift run --package-path ConformanceHarness
xcodebuild -scheme DProvenanceKit-Package -destination 'generic/platform=macOS' CODE_SIGNING_ALLOWED=NO build
xcodebuild -scheme DProvenanceKit-Package -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

A Linux documentation check is not a substitute for executing these Apple builds.

## Publication gates

- [x] Merge the Swift preparation PR and tag its merge commit. [PR #169](https://github.com/Therealdk8890/DProvenanceKit/pull/169)
- [x] Verify CI on the tagged Swift source and compare all 11 shared vector blobs and the malformed-attestation fixture with the Python tag. [Swift CI run](https://github.com/Therealdk8890/DProvenanceKit/actions/runs/45076495493)
- [x] Publish the Swift GitHub Release and confirm the Python tag, release and PyPI artifacts listed above.
- [x] Update the public install and release-status documentation.
- [ ] Verify a fresh Swift consumer resolves the tag and builds its supported library targets.
