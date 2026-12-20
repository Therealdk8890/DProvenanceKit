# Changelog

All notable changes to DProvenanceKit are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims to
follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The [EvoScientist demo](https://dprovenance.dev/demo/evoscientist/) compares
  eight rubric scenarios and includes a Python kit for replaying local
  single-shot grading streams.

- The [GPT Researcher demo](https://dprovenance.dev/demo/gpt-researcher/) compares
  six recorded runs and includes a Python kit to reproduce the difference between
  a valid BM25 fallback and an injected filter bypass.

- An [offline verifier](docs/INDEPENDENT_VERIFIER.md) checks signed trace attestations
  and role-bound v2 proof packs in a browser or with Node.js, without either SDK.

- The [interactive approval demo](site/demo/index.html) compares tool calls
  with recorded decisions across seven scripted cases and two gate policies.

- A local LangChain trial and GitHub Actions check demonstrate a missing account
  verification step. A pair of OpenTelemetry fixtures shows how to compare
  existing traces with the Python CLI.

### Changed

- The homepage shows how a recorded denial changes an approval test, with
  separate local quickstarts for Python and Swift.

### Fixed

- SQLite preserves nested Boolean grouping when combining trace queries.

## [0.11.0] - 2026-11-22

### Fixed
- DProvenanceFoundationModels builds against the shipping OS 27 SDK (Xcode 27). The
  transcript bridge matched `Transcript.Segment.custom`, a case from an early 27.0 beta
  that Apple removed before release, so every Xcode 27 consumer build failed with
  `Type 'Transcript.Segment' has no member 'custom'` (seen in CaseClarity's Xcode Cloud
  builds since 0.9.0). Attachment segments are still skipped and counted. CI now builds
  the Foundation Models targets on the `xcode-27` runner image, so the
  `canImport(FoundationModels, _version: 2.0)` branches are compiled somewhere.

### Added
- `DPKGateVerdict` (DProvenanceOTel): a gate verdict as OpenTelemetry attributes. It is the
  Swift twin of Python `dprovenancekit.exporters.GateVerdict`, emitting `dpk.gate.*`
  attributes and the standard `gen_ai.evaluation.result` event
  (`evaluationResultEvent(timeUnixNano:)`). Build it from `dpk gate --json` output
  (`init(gateJSON:)`) or from the shared JSON form. The contract is pinned by the shared
  `otel_verdict_attributes.json` vector, which the conformance harness (category 7) and
  `DPKGateVerdictTests` reproduce.
- `OTLPAnyValue.array` and `OTLPKeyValue.stringArray(_:_:)`: OTLP `arrayValue`
  attributes. Empty `arrayValue` objects decode as empty arrays.

### Security
- Proof packs: a pack whose signed trace records the artifact digest beside a different
  `role` now fails with the new `ProofPackVerificationFailure.artifactRoleMismatch(index:)`
  under v1 (v2 already failed it as `artifactNotBound`). Previously a v2 pack rewritten as `proofPackVersion: 1` with a new role
  verified (exit 0). `requireRoleBinding` still defaults to `false`; genuine v1 packs whose
  traces record no role keep verifying as value-presence-only, and their certificates now
  say `VERIFIED (ROLE NOT SIGNER-VOUCHED)` in the headline. Source note: exhaustive
  `switch`es over `ProofPackVerificationFailure` need the new case.
- Proof-pack role and digest matching is byte-exact UTF-8 instead of Swift `String ==`
  (Unicode canonical equivalence), matching the Python verifier.
- **Default change:** `CloudTraceStore`, `CloudWriter` and `OTLPHTTPExporter` refuse to
  send credentials (the cloud API key; OTLP headers such as `Authorization` or
  `x-api-key`) over plain `http` to a non-loopback host. Cloud reads throw
  `CloudTraceStoreError.insecureEndpoint`; refused ingest batches are quarantined
  immediately instead of retried; OTLP exports throw `OTelExportError.insecureEndpoint`.
  `https` and loopback (`localhost`, `*.localhost`, `127.x.x.x`, `::1`) are unaffected.
  Opt out per instance with `allowInsecureTransport: true` /
  `Configuration.allowInsecureTransport = true`. Policy is exposed as
  `DPKTransportSecurity.allowsCredentials(to:)`.
- `RFC3161TimestampVerifier.verify` and `verifyExternalTimestamp` accept
  `trustedKeyIDs:` to pin the DPK signer in the same call; results now report
  `attestationTrust` (`.embeddedKeyOnly` unless pinned) and `attestationFailure`.
  Previously a valid timestamp result said nothing about who signed the attestation.
- `dpk verify` escapes terminal control, C1 and bidi-control characters in
  producer-supplied labels (artifact roles, event type identifiers, failure and
  decoding-error text, and text certificates) as `\u{XXXX}`, so a crafted pack cannot
  rewrite or reorder what the terminal shows.

### Fixed
- README "Gate your own agent in an afternoon": the walkthrough said to delete the
  `verify_account_status(...)` call in `agent_stub.py`, which leaves `is_active` undefined and
  crashes the agent with `NameError` before the gate runs. It now says to change the line to
  `is_active = True`.
- `OTLPHTTPExporter` preserves an endpoint's query string instead of appending
  `/v1/traces` after it.
- Corrected the `externalTimestamp` documentation: the token's imprint covers the
  attestation's canonical signing payload (all fields except the signature bytes).
- **Behavior change:** `SQLiteTraceStore.lineageEdges(of:)` / `impactEdges(of:)` throw
  `TraceError.corruptEdgeRow` for a persisted edge row that does not decode. An unknown
  edge type was previously rewritten to `.informed` and a malformed UUID row skipped,
  silently changing or truncating lineage.
- A payload whose type does not match the active run (`DProvenanceKit<U>.record` inside a
  `DProvenanceKit<T>` run) is still dropped, but is now counted in
  `ActiveTraceRun.payloadTypeMismatchCount` and logged once per run in DEBUG builds. The
  FoundationModels recorders probe the run type first, so they never trip it.
- `TraceWriteBuffer` bounds pending lineage edges (`BufferCapacity.maxPendingEdges`,
  default 100,000). An edge refused at the cap is counted as a structural drop, so
  `dropStats.preservedIntegrity` reports it; previously the edge queue grew without limit
  while the writer was stalled.
- Attestation edge anchoring is a single linear BFS instead of a quadratic fixpoint;
  results, including which dangling edge is reported, are unchanged.
- `RawTraceStore` no longer substitutes `"{}"` for a payload that is not valid UTF-8 (it
  returns a lossy decoding and `payloadIsValidUTF8 == false`) and no longer traps on a
  negative stored `sequence`. Event sequences are stored and read by bit pattern.
- **Behavior change:** `SQLiteTraceStore` refuses to open a file whose `user_version` is
  newer than it understands (`SQLiteError.unsupportedSchemaVersion`), and schema
  migrations use the new throwing `SQLiteConnection.readUserVersion()` /
  `setUserVersion(_:)` instead of a setter that swallowed write errors.

- **Behavior change:** `dpk verify --out=<path>` without `--certificate` now exits 2
  (`--out` only ever wrote a certificate; it previously printed to stdout and left the
  requested file unwritten). `--help` documents `--certificate=text|html` and what
  `--out` does per mode.

### Compatibility
- New enum case `OTLPAnyValue.array` affects exhaustive `switch` statements over
  `OTLPAnyValue` without a `default`. Existing wire output is unchanged: no current
  attribute switches to arrays (`dpk.derived_from` stays a comma-joined string).
- New enum cases (`CloudTraceStoreError.insecureEndpoint`,
  `OTelExportError.insecureEndpoint`) affect exhaustive `switch` statements without a
  `default`. All new parameters and properties are defaulted, so existing call sites
  compile unchanged.
- New enum cases (`TraceError.corruptEdgeRow`, `SQLiteError.unsupportedSchemaVersion`)
  affect exhaustive `switch` statements without a `default`. New parameters and
  properties are defaulted; the non-throwing `userVersion` property remains.

### Repository
- CI hygiene: Dependabot now tracks GitHub Actions and the WebVisualizer's npm
  dependencies; the unreferenced
  `scripts/check_version_surface.sh` (superseded by
  `.github/scripts/check-release-surfaces.sh`) is removed.
- `swift run --package-path ConformanceHarness` works from a clone whose directory is
  not named `DProvenanceKit`.
- The test target excludes its on-disk interop fixtures, silencing SwiftPM's
  "unhandled files" warning.
- `.gitleaks.toml` extends the default ruleset with a narrow allowlist for public signer
  key IDs, so golden vectors cannot turn the secret scan red.
- WebVisualizer dev dependencies updated (`npm audit fix`): vite 8.3.8 and its
  transitive nanoid/source-map-js; `npm audit` reports 0 vulnerabilities.
- Vendored conformance vectors re-synced from DProvenanceKitPython `main` (f71ca8a):
  `event_chain_v1_candidate.json` and `otel_verdict_attributes.json` added to
  `ConformanceHarness/vectors/`, so the vector-sync check passes again. Byte-identical
  copies; the harness loads vectors by name, so no Swift behavior changes.

## [0.10.0] - 2026-11-15

Published on GitHub as part of the coordinated Swift/Python 0.10.0 release.

### Added
- Experimental Structural Alignment v1 engine with integer basis-point scoring,
  deterministic assignment, independent F1/hierarchy/order gates and shared
  Python/Swift golden and negative vectors. It is opt-in and does not replace the
  existing alignment engine or frozen Trace Specification v1.
- Experimental deterministic configuration fingerprints and signed Ed25519 manifests
  verified using CryptoKit against caller-supplied trusted-key policy.
- Canonical reasoning-history object encoding, decoding and SHA-256 addressing, plus
  bounded, read-only portable bundle verification and P-256 signature trust reporting.
  Shared fixtures cover the Python/Swift exchange; Swift does not implement Python's
  local repository operations, branch storage or web workbench.
- Shared malformed DPK-BINARY-V1 attestation-wire conformance tests and CI fixture-parity
  checks alongside the structural-alignment/configuration/repository vector families.
- Documentation of the independently usable OSS evidence engine and the separate
  NobodySystems private-alpha operational layer, with delivered and planned scope explicit.

### Fixed
- Alignment snapshots reject inconsistent provenance metadata.
- Typed comparisons with undecodable persisted events expose incomplete input and a
  conservative high-risk/indeterminate result instead of implying reliable equivalence.
- RFC 3161 verification enforces critical timestamping-only extended key usage and
  signer-certificate validity at the timestamp's `genTime`.

### Compatibility and scope
- Existing complete-input matching, profile hashes, frozen Trace Specification v1,
  DPK-BINARY-V1 attestation encoding and proof-pack formats are unchanged.
- Stricter timestamp certificate validation can reject tokens previously accepted;
  the authenticated CMS path remains macOS-only and uses explicit pinned-TSA trust,
  not general PKI-chain validation. iOS structural checks do not authenticate the signer.
- A valid signature or bundle establishes recorded integrity relative to the supplied
  trust policy, not content truth, complete observation or authorization to execute.
- Structural Alignment v1 and configuration authorization remain experimental.
  Publishing this SDK version does not promote those independent contracts to stable.
- Matching SDK versions identify a coordinated release, not identical features.
  See the [0.10.0 release checklist](docs/RELEASE_0.10.0.md) for publication gates.

## [0.9.2] - 2026-11-06

### Added
- **Optional RFC 3161 external timestamps for Swift attestations.** Attestation documents can carry an external timestamp token bound to the canonical signing payload. The current platform boundary is explicit: the pinned-TSA CMS verification path is macOS-only; the iOS path performs structural checks and does not authenticate the CMS signer. This is an external time assertion, not proof that a trace is truthful or complete.
- **External evidence-anchor interoperability contract.** Added a digest-anchor contract and portable Evidentia exchange fixtures/tests. This defines an integration boundary; it does not ship or operate a transparency-log client or service.
- **WarrantKit runtime-evidence interoperability coverage.** Added a runtime-pinned evidence fixture and proof-pack verification tests for the exchange boundary. This demonstrates evidence-format interoperability, not an authorization decision or independent proof that the originating runtime behaved truthfully.

### Changed
- **Verification receipts now report source recheck outcomes more precisely.** Role-keyed source rechecks distinguish missing digests, matching digests, and ambiguous role matches; incomplete or ambiguous rechecks remain explicit rather than being collapsed into a verified result.
- **Attestation input validation is stricter.** Canonical DPK-BINARY-V1 inputs are enforced at the wire boundary; malformed or non-canonical inputs fail closed.
- **CI workflow actions are pinned to immutable commit references** to reduce supply-chain exposure.
- **The Swift README now points Python users to the official OpenAI Agents SDK external tracing processor listing** and the Python integration guide. The adapter remains a Python capability.

### Validation and scope notes
- RFC 3161 coverage now includes bounded/adversarial DER parsing and a fixed signed-CMS fixture with signature, message-imprint, nonce, and signer-certificate checks. This is not evidence of live TSA interoperability or complete PKI validation; live TSA interoperability and end-to-end certificate-pin rejection through the public document verifier remain follow-up coverage.
- External-anchor fixtures validate exchange contracts only. They do not establish a production transparency-log integration.
- Swift and Python share the DProvenanceKit product release version. Matching version numbers do not imply feature parity or interchangeable package artifacts; the GitHub Action continues to pin and consume the Python package independently.

## [0.9.0] - 2026-09-22

### Added
- **Phase 1C Verification Receipt projector.** `VerificationReceipt`,
  `VerificationInvariant` / `claim-path-v1`, and `VerificationReceiptProjector`
  project a real `ProofPackDocument` through the shared invariant into a
  schema-aligned receipt. Status is evaluated (integrity → tampered, else
  invariant → incomplete, else verified) — not schema-inferred.
  **Verified ≠ claim objectively true.** Golden tests under
  `VerificationReceiptProjectorTests` load Phase 0 fixtures and exercise all
  three statuses via real packs. See `docs/VERIFICATION_RECEIPT.md`.

## [0.8.1] - 2026-07-28

### Fixed
- **Proof packs now bind artifacts recorded through `AnyTraceableEvent`.** That type carries
  its domain payload as a JSON *string* under `rawJSON`, so an event recorded through it
  encodes as `{"priorityValue":…,"rawJSON":"{…}","typeIdentifier":…}`. The binding search
  walks parsed objects, so a `role`/`sha256` pair inside that string was unreachable and
  *every* artifact in such a trace failed with `artifactNotBound` — DProvenanceKit's own
  erasure type silently defeated DProvenanceKit's own proof packs. Any consumer that ingests
  an external trace (rather than recording typed events) hit this: a perfectly well-formed,
  correctly signed trace could never produce a usable pack. The verifier now unwraps exactly
  this shape before searching. Covered by `ProofPackErasedPayloadTests`.

  Unwrapping is deliberately restricted to `AnyTraceableEvent`'s exact three-key shape rather
  than "any string that parses as JSON": an application that echoes user-controlled text into
  its trace must never thereby sign a role/digest pair it did not intend to vouch for. The
  change only ever reaches bytes already covered by the signature, and it does not weaken v2
  role binding — relabelling an artifact after signing, or substituting its bytes, still
  fails. This makes strictly more packs verify and none fewer, so a pack that verified before
  still verifies.

## [0.8.0] - 2026-07-25

### Added
- **`dpk verify --proof-pack` can now render a human-readable verification certificate**
  via `--certificate=text|html` (with optional `--out`). Verification previously ended at
  an exit code, which serves an engineer but not the lawyer, adjuster, or underwriter who
  has to act on the result. The renderer lives in `DProvenanceKit` rather than the CLI, so
  downstream consumers can emit certificates in-process instead of shelling out. HTML
  output is self-contained — no external CSS, fonts, or scripts — so it prints to PDF
  anywhere and stays readable when archived in a case file years later; a test pins that
  property. The certificate states its own limits in the body rather than a footnote: it
  attests signature and hash integrity, not the truthfulness of the content, completeness
  of capture, trusted time, binary identity, or regulatory compliance. It distinguishes
  role-bound coverage from value-presence-only, and discloses unpinned signers plainly
  rather than implying the signature means more than it does. Covered by
  `ProofPackCertificateTests`.
- **`DProvenanceKitVersion.current`**, stamped into every certificate so a reader can
  reproduce a result against the version that produced it. It is held to the newest
  released changelog heading by `.github/scripts/check-release-surfaces.sh`, so cutting a
  release without updating it fails CI.

### Changed
- **`align()` on large traces is ~2 orders of magnitude faster, with unchanged semantics.**
  The 10,000-event rows of the published operating envelope drop from 59.8 s / 78.6 s
  (distinct types / ambiguity stress) to 0.20 s / 0.41 s on the same M4, and the
  1,000-event rows from ~0.6–0.8 s to under 10 ms. The all-pairs matcher and its verdicts
  are untouched — the conformance corpus still gates at 13/13 with identical TP/FP/FN —
  but the engine no longer pays three overlapping quadratic passes to reach them: the
  candidate scan now uses allocation-free scoring over flat hoisted arrays with interned
  type identifiers, the interpreter's ambiguity rebuild reuses the matcher's candidate
  table instead of re-scoring every pair, `firstIndex`/inversion scans are linear, and
  large scans fan out across cores with order-preserving stitching. New
  `AlignmentFastPathParityTests` pin the optimized paths bit-identical to reference
  implementations (including the evidence-capturing path, which keeps the legacy
  interpretation pass).
- **`TraceEquivalenceEvaluator` closures are now invoked concurrently** during large
  matcher scans (they always had to be `@Sendable`; that contract is now exercised).
  Keep evaluators pure — results are deterministic and identical to the serial scan,
  but a closure that mutates shared state under a lock will now see interleaved calls.

### Fixed
- **`SQLiteWriter` no longer leaks run-metadata cache entries, and a resumed run keeps
  its true `runs.event_count`.** The background writer's per-run `RunState` cache is now
  bounded — a new `runMaintenance(now:)` idle sweep (default 300 s) plus a hard-cap
  backstop (default 50,000 runs) evict only *clean* entries, so eviction is always
  count-preserving — instead of accumulating one entry per distinct `run_id` for the life
  of the process (nothing in the append-only event stream signals "run complete"). A run
  recorded across a process restart, or resumed after a cache eviction, now seeds its
  count from the persisted `runs.event_count` (via a cached prepared statement) and the
  UPSERT is hardened to `event_count = MAX(event_count, excluded)` — monotonic, since
  events are append-only — so the cumulative total surfaced by `RawTraceStore` can no
  longer be clobbered downward to only the events seen since the resume. Covered by
  `SQLiteWriterRunStateTests`.

## [0.7.0] - 2026-07-18

> **Source-breaking (proof packs).** `ProofPackVerificationFailure` gains a `.roleBindingRequired`
> case — an exhaustive `switch` over it without a `default` will no longer compile — and the
> public `ProofPackArtifactBinding.init` gains a required `strength:` parameter, breaking any
> code that constructs one directly. Both are permitted pre-1.0; flagged here for consumers.

### Added
- **`AlignmentScaleBenchmark` + a published operating envelope.** A deterministic
  release-mode benchmark (`swift run -c release AlignmentScaleBenchmark`) times
  `align()` and `diff()` at 100 / 1,000 / 10,000 events, including a matching-ambiguity
  stress case, and BENCHMARKS.md now publishes the measured envelope as an informative
  (non-contractual) section: `align()` is quadratic in trace size (~0.6 s at 1k events,
  ~60–79 s at 10k on an M4), `diff()` is effectively free at every size, with guidance
  on when to gate on which. Runtime timings remain outside the conformance contract.
- **`CloudTraceStore` now implements its complete versioned read surface.** Typed
  capability negotiation, paginated `queryRuns` (including the limit overload),
  `getRun`, `getEvents`, lineage, and impact reads share one authenticated `/v1`
  contract and one fail-closed status/response validator. Payload-schema drift is
  exposed through `TraceRun.undecodedEventCount`; malformed identity, graph, type,
  priority, schema-version, and pagination evidence is rejected rather than coerced
  or silently dropped. Hosted reads refuse to run while any prior batch remains
  quarantined, avoiding a stale read that pretends poison/exhausted writes arrived.
  `shutdown(timeout:)` closes intake before a bounded final drain, with one deadline
  covering ticker exit and delivery — each send attempt is bounded by the remaining
  deadline budget rather than URLSession's 60-second default, and a shutdown that
  cancels the ticker mid-send leaves the in-flight batch retained without counting
  the cancellation against the circuit breaker — so racing/post-close events and
  edges are either delivered or counted, and a healthy endpoint never reads as an
  outage during shutdown. Single-value payloads (for example a `String` raw-value
  event enum) ride the ingest wire as JSON and round-trip through the typed read
  path instead of falling into an irreversible base64 form. Ingest now treats the
  server's permanent 400, 409, and 422 rejections as quarantine outcomes while
  keeping 429 and 5xx retryable. Source compatibility note: `CloudTraceStoreError`
  gains `.undeliveredQuarantine(count:)` and `.invalidResponse(endpoint:reason:)`,
  so exhaustive switches must add the new cases (or a `default`).
- **CI now guards the public release surfaces.** `.github/scripts/check-release-surfaces.sh`
  (wired into the required boundary-guard job, with a `--self-test` mode) fails the build
  when the README, COMMERCIAL.md, or site install snippets disagree with the newest
  released CHANGELOG version. It checks surface consistency only; tag existence at
  release time remains a release-checklist step.
- **Proof pack `proofPackVersion: 2` binds the artifact `role`, not just its bytes.** In v1,
  an artifact's `role`/`mediaType` sat outside the signature: a genuinely-signed pack could
  be re-wrapped with a different `role` (same bytes) and still verify VALID — even under
  `--trusted-key` — with the attacker's role reported as if vouched. v2 requires a signed
  event payload object with a **`role` key equal to the artifact's role and a `sha256` key
  equal to its digest** (the shape producers were already told to record), so a relabel after
  signing fails to bind — and matching the specific keys, not any sibling string, keeps a
  co-located `status`/`stage` value from being usable as the role. New packs default to v2.
  `ProofPackVerification.bindingStrength` / `ProofPackArtifactBinding.strength` report
  `.roleBound` (v2) vs `.valuePresenceOnly` (v1), and `dpk verify --proof-pack` prints a
  warning for v1 packs. For fail-closed integration, `verify(requireRoleBinding: true)` (CLI
  `--require-role-binding`) rejects a v1 pack outright with `.roleBindingRequired`.
  `mediaType` remains informational and unsigned in both versions.

- **`CloudTraceStore.retentionStats()` makes quarantine visible in the honesty surface.**
  The new `CloudRetentionStats` reports drops AND the in-memory quarantine (per tier, edges
  as structural) with one combined `preservedIntegrity` bit — closing the gap where a poison
  batch resolved `flush()` successfully while `dropStats.preservedIntegrity` stayed `true`
  over undelivered critical events. `CloudWriter.quarantinedStats()` backs it, computed from
  the quarantine queue itself. `queryQuarantinedEvents` now logs rows it omits because their
  payload no longer decodes, instead of silently shrinking the one retrieval path.
- **`FoundationModelsLiveQuickstart`** calls Apple's real on-device model when available,
  then prints the answer, captured event timeline, drop/integrity status, and standalone SQLite
  artifact path. An unavailable model still produces a visible `fm_model_availability` trace.

### Changed
- **`TraceRun` now normalizes its events to ascending `sequence` at construction** (ties
  keep the caller's relative order). DESIGN.md declares `sequence` the authoritative causal
  order, but the alignment and diff engines measure order over the events array, and nothing
  sorted it — so a hand-assembled run (e.g. events decoded from a consumer's own JSON) could
  silently produce different regression verdicts than the same run loaded from a store.
  Store-loaded runs were always sorted and are unaffected. Behavior changes only for
  hand-built arrays whose assembly order contradicted their sequences: a causal inversion of
  two critical steps now correctly fires the regression verdict, with backing `.reordered`
  findings — verdict and findings still share one ordering basis, so the verdict fires only
  when an array-position inversion exists. Two consequences for those hand-built runs:
  the diff engine no longer manufactures spurious added/removed pairs against a
  store-loaded twin, and `attest(run:)`/`verify(_:for:)` now succeed where they previously
  threw `nonMonotonicSequence` (fail-to-pass only: the sequence values are inside the
  signed canonical bytes, so no previously-valid attestation changes digest and permuting
  an array can never alter the verified causal order). The raw `AttestableTrace(events:)`
  path is untouched and remains strict.
- **v1 proof packs still verify but are labeled.** They are accepted for backward
  compatibility with binding strength `.valuePresenceOnly`; re-issue as v2 to bind the role.
  A committed `docs/test-vectors/proof-pack-v2.json` vector is checked by the suite alongside
  the existing v1 vector.
- **Fidelity invariants documented as self-consistency diagnostics.** The
  `ExplainabilityAuditor` / `FidelityVector` docs (and SEMANTICS.md Invariant G) now state
  precisely what the scores verify — the coherence of the engine's own evidence chain — and
  what they cannot: semantic correctness of an alignment. Coverage and completeness are 1.0
  by construction on the shipped pipeline, scores dilute proportionally, and nothing gates
  on them. Behavior is unchanged.

### Fixed
- **`SQLiteTraceStore.getEvents(ids:)` now performs the IN-clause chunking it always
  promised.** Id sets are batched 900 per statement, so lineage/impact closures over more
  than ~1,000 events can no longer exceed a stock SQLite build's 999-parameter cap; a
  2,050-id regression test (chunks of 900/900/250) pins every id coming back exactly
  once across chunk boundaries. (#75)
- **Swift 6.0/6.1 consumers can build the package again.** `DProvenanceFoundationModels`'
  FM session files use `nonisolated(nonsending)` (Swift 6.2+ syntax), and inactive
  `#if canImport` regions must still parse — so any consumer build on Swift 6.0/6.1
  failed at parse time even though it never used the FM APIs (#57, first hit by
  dpk-starter on a stock `macos-15` runner). The FM session surface (and the tests that
  reference it) now sits behind an outer `#if compiler(>=6.2)` gate, whose inactive
  branch is lexed but not parsed: on older toolchains those files compile out exactly as
  they already did on SDKs without FoundationModels, and the module's snapshot/diff/
  redaction types remain available. A new CI job builds the library targets on a Swift
  6.1 runner — the environment that reproduced #57 — so both this gate and the core
  library's `#if compiler(>=6.2)` fallback branches are now compiled on every PR instead
  of shipped untested. README documents the toolchain floor explicitly.
- **`CloudWriter` no longer wedges permanently after an outage that recovers while the
  buffer is idle.** The circuit breaker's single half-open probe could be consumed by an
  idle tick that had nothing to send, stranding the breaker in `.halfOpen` so the writer
  never sent again for the process lifetime and `flush()` threw `flushTimedOut` forever.
  The unit of work is now determined before the breaker is consulted, so an empty drain
  returns without touching the probe. (#66)
- **The typed SQLite store no longer silently drops rows whose payloads fail to decode.**
  `TraceRun.undecodedEventCount` surfaces schema-drifted rows, fully-undecodable runs stay
  visible, payload-predicate queries exclude zero-inspectable runs instead of reporting a
  false clean, and `AttestableTrace` refuses to attest a partial view via
  `TraceAttestationError.undecodedEvents(count:)`. (#67)
- **`RegressionRisk` no longer misses materially-changed or skipped critical steps.** The risk
  verdict was derived only from `.removed`/`.reordered` alignment states, but a critical step
  that was changed or skipped binds to a same-type event (type match alone clears the matcher
  threshold), gets classified `.ambiguous`, and so escaped the verdict entirely — a tampered or
  skipped critical decision reported `RegressionRisk.none` on the flagship `strictAuditV1`
  profile, the exact regressions the engine exists to catch (SEMANTICS.md Def 5 / Invariant A/E).
  The verdict is now derived from the equivalence outcome: a critical step that is removed, bound
  below the profile's `semanticThreshold`, or reordered relative to another **critical** step
  fires HIGH. Reorder is computed over critical pairs only, so a benign structural/diagnostic step
  moving past a stationary critical no longer fires a false HIGH. Alignment states, findings, and
  every calibrated corpus case are unchanged; this only corrects the risk level. Behavior change:
  runs that previously (incorrectly) reported `.none` may now report `.high`.
- **Swift 6.2+ main-actor call sites can use `run`, `runReturningID`, `withEngine`, and
  `withSpan` without manually annotating closures `@Sendable`.** The async scope APIs now use
  caller-executor semantics on compilers that support them, while preserving the existing API
  for older Swift 6 compilers.

## [0.6.1] - 2026-07-15

### Fixed
- **Swift Package Index Xcode compatibility builds now compile the full package on iOS.**
  The Quickstart and Foundation Models regression demo keep their `@main` entry points in
  conventionally named source files instead of `main.swift`, avoiding Xcode's conflicting
  top-level-code interpretation when it builds the generated `DProvenanceKit-Package` scheme.

### Changed
- CI now builds the same generated full-package Xcode scheme that Swift Package Index selects
  for both macOS and iOS, rather than checking only selected iOS library schemes.

## [0.6.0] - 2026-07-13

### Added
- **Proof packs** — a single self-contained JSON document (`ProofPackDocument`) carrying a
  signed trace attestation plus the artifact bytes the trace vouches for (`ProofPackArtifact`,
  utf8 or base64). `verify(trustedKeyIDs:)` checks the attestation exactly as before, then
  fail-closed re-derives each embedded artifact's SHA-256 and requires it to appear as a string
  leaf inside a signed event payload, reporting which event bound each artifact. Wrapping adds
  nothing to the canonical or signed bytes, so existing attestations can be packed without
  re-signing. Verified offline with `dpk verify --in=pack.json --proof-pack [--trusted-key=…]`.
  Format, producer rules, and threat model in `docs/PROOF_PACK.md`; a committed
  `docs/test-vectors/proof-pack-v1.json` vector is checked by the test suite.
- CI now fails loudly if the vendored conformance vectors drift from the canonical
  copies in the Python port (`vector-sync` workflow).

### Fixed
- **Opening a SQLite store no longer races a closing one.** `busy_timeout` is now
  installed immediately after the handle opens — before `journal_mode=WAL`, the first
  pragma that touches the database file. Previously a connection opened while another
  connection to the same store was mid-close (the last close briefly holds the file
  exclusively to checkpoint the WAL) could throw an instant "database is locked" from
  init instead of taking the bounded 5-second wait.
- **Legacy stores with differently-cased columns open cleanly.** The schema backfill
  now checks column presence via `PRAGMA table_info` with case-insensitive comparison
  before issuing `ALTER TABLE ADD COLUMN`, instead of firing the ALTERs unconditionally
  and swallowing failures. A legacy database that declared `span_id`/`parent_span_id`/
  `schema_version` in a different case no longer fails init with "duplicate column
  name", spurious duplicate-column error logs on every launch are gone, and genuine
  migration failures now propagate instead of being silently discarded.

### Changed
- README surfaces the [Python port](https://github.com/Therealdk8890/DProvenanceKitPython)
  at the top: same recording API, query DSL, diff/alignment engines, and CI gate, with
  adapters for LangChain, the OpenAI Agents SDK, LlamaIndex, and CrewAI.

## [0.5.0] - 2026-07-11

> **Breaking release.** Several fixes below are deliberately fail-closed and therefore
> breaking — the cloud `/ingest` wire format, stricter attestation edge validation
> (previously-signed documents containing self/duplicate/dangling edges now fail
> verification, and `TraceAttestationError`/`TraceAttestationVerificationFailure`
> gained cases that break exhaustive switches), and CLI arguments that used to be
> silently ignored now exit 2. Hence 0.5.0 rather than a 0.4.x patch — and note that
> SwiftPM's `from: "0.4.0"` still auto-flows this release to consumers, so the bump
> is a signal, not a shield.

### Fixed
- **CLI trust controls now fail closed.** Unknown, malformed, empty, duplicated, or
  out-of-range arguments exit 2 instead of being silently ignored: `--trusted-key=` with an
  empty or non-64-hex value no longer downgrades `dpk verify` to unpinned verification, and
  `--min-f1=bogus`/`nan`/`-0.1` no longer lets `evaluate --gate` pass without an F1 floor
  (`--min-f1` also requires `--gate`, and `web-export --case=<unknown>` no longer silently
  exports a different case).
- **SQLite round-trips preserve `TraceEvent.schemaVersion`.** A new `schema_version` column
  (auto-migrated on open; read-only legacy files fall back to implicit version 1) means a
  version-2 event can no longer be reloaded as version 1 and signed into an attestation with
  false schema metadata.
- **`RawTraceStore` restores persisted event ids** instead of minting a fresh `UUID` per read,
  so inspector reloads keep stable identity, rows join against lineage edges and exported
  `dpk.event_id`s, and two reads of the same store compare equal. `RawTraceEvent` also exposes
  `schemaVersion`.
- **Cloud ingestion no longer lies.** `CloudTraceStore.record` sends the recorded `event.id`
  (quarantined events round-trip with their original identity) and carries `schema_version`;
  payloads that fail to encode are counted in `dropStats`; lineage edges are drained and
  transmitted with each batch — previously queued forever — and stay attached through retry
  and quarantine (`CloudWriter.getQuarantinedEdges()`); `flush()` waits for pending edges.
- **Lost lineage edges break `preservedIntegrity`.** A failed SQLite batch insert now counts
  its edges as structural losses, including edge-only batches that previously left
  `dropStats` untouched.
- **`SQLiteConnection.transaction` is serialized.** Concurrent transactions on the shared
  connection could interleave BEGIN…COMMIT, letting one thread's failed BEGIN roll back
  another's staged writes while its remaining statements auto-committed piecemeal.
- **Attestations validate edge structure.** Signing and verification reject self-referential
  edges, duplicate edges, and edges with no connection to the attested run (cross-run lineage
  chains that anchor to the run's events remain valid).

### Changed
- **Cloud `/ingest` wire format** is now an `{"events": […], "edges": […]}` envelope instead
  of a bare event array, so lineage edges ship with the events they were drained with (see
  `docs/CLOUD.md` for the full contract).
- Foundation Models quickstarts (README, `docs/foundation-models.md`, dprovenance.dev) now
  include the required `import FoundationModels`; the site and `COMMERCIAL.md` install
  snippets reference `0.4.0`, and the site leads with the attestation positioning.

### Added
- **`SQLiteTraceStore.close()`** — flushes everything pending, stops the background writer,
  checkpoints the WAL, and leaves the store file in rollback-journal mode so it can be archived,
  rotated, or copied as a single complete file. Returns whether that single-file guarantee holds
  (`false` when a concurrent reader pinned the WAL — archive the `-wal`/`-shm` companions too).
  Idempotent, and safe against racing writes: events recorded after `close()` are counted in
  `dropStats` rather than dropped silently, edges linked after `close()` are counted as
  structural losses, and post-close reads go through a read-only connection that cannot modify
  the archived file. The non-destructive attest-then-rotate retention pattern it enables is
  documented in `docs/ATTESTATION.md`.
- **`SQLiteOpenMode`** — `SQLiteConnection` can now open `.readOnly` (fails on a missing file,
  rejects every write) and `.readOnlyImmutable` (reads bare single-file WAL stores that a plain
  read-only connection cannot open).
- A complete, copy-pasteable Keychain persistence recipe for attestation signing keys in
  `docs/ATTESTATION.md`, and a "Tracing multi-session pipelines" guide (labeled span-path
  subtrees, RAG-is-a-tool-call framing) in `docs/foundation-models.md`.

### Changed
- **`RawTraceStore` now opens store files strictly read-only.** Previously it opened with
  `CREATE | READWRITE` and WAL pragmas, so a mistyped path silently created an empty database
  and an inspector could mutate a store file it didn't own. A missing file now throws, and bare
  single-file stores (no `-wal` companion) are read through SQLite's immutable mode.
- Runtime diagnostics (writer flush/insert failures, cloud batch quarantine, live anomaly
  matches, snapshot drift) now go through `os.Logger` under the `com.dprovenancekit` subsystem
  instead of `print`, with payload-bearing text privacy-redacted in release logs.
- Repositioned the README around on-device provenance and cryptographic attestation, added a
  release badge and signed-artifact quickstart, made export explicitly opt-in, replaced the
  generic experimental label with an honest public-beta status, and clarified that the public
  repository is Apache 2.0 with no production-use restriction.
- Restored two useful fixes from the obsolete alignment branch: run-metadata dirty flags now
  clear only after the enclosing SQLite transaction commits, and the SwiftPM sample promotes
  itself to a foreground macOS app when launched from the command line.

## [0.4.0] - 2026-07-10

### Added
- **Offline trace attestation** — canonical, domain-separated trace documents signed with
  CryptoKit P-256/SHA-256. Attestations cover event order, payloads, identifiers, timestamps,
  span relationships, and supplied lineage edges; software and optional Secure Enclave keys
  share one API.
- **`dpk verify`** — an offline verifier for portable attestation JSON, with explicit
  embedded-key integrity mode and trusted-key pinning for signer identity. `dpk attest-demo`
  produces a disposable signed corpus trace for evaluation.
- **Attestation assurance surface** — adversarial modification/deletion/reordering tests, a
  committed public verification vector, canonicalization documentation, key-lifecycle guidance,
  and an explicit threat model covering capture completeness, trusted time, endpoint compromise,
  privacy, and compliance boundaries.

### Changed
- Fidelity scoring now uses typed expected/actual evidence pairs, keeping each evidence item
  tied to its semantic category so diagnostics do not cross-match unrelated finding types.
- Removed the nonexistent `0.3.1` install reference, restored `0.3.0` as the release floor, and called out
  the Apple platform floor (`.macOS(.v13)` / `.iOS(.v16)`) for clean SwiftPM adoption.
- Made the bundled WebVisualizer easier to try from a release: visible sample state,
  one-click sample reset, current JSON download, corrected export command copy, and browser
  smoke coverage for the reset path.
- Silenced local Swift compile warnings in the Foundation Models regression demo and OTel
  integration tests without changing runtime behavior.

## [0.3.0] - 2026-07-09

### Added
- **`WebDiffExport`** — a `Codable` projection of a run comparison into the exact JSON the
  bundled WebVisualizer consumes (summary, metrics, timeline, and a color-coded reasoning tree).
  Built from a `TraceAlignmentResult` — its per-event `state` supplies added/removed *and*
  changed/unchanged — with deterministic output (positional node ids, fixed-time-zone dates,
  sorted keys with `.withoutEscapingSlashes`, and a dependency-free FNV-1a fingerprint).
  `swift run DProvenanceKitCLI web-export [--case=<name>] [--out=<path>]` emits a document for
  any corpus case; contract in `WebVisualizer/SCHEMA.md`.
- **Foundation Models regression demo** — a runnable executable
  (`swift run FoundationModelsRegressionDemo [--gate]`) that ingests two weather-agent
  transcripts (before/after a model update where the agent silently stops calling its tool),
  catches the dropped critical step as a `HIGH`-risk regression via structural diff + semantic
  alignment, fails a CI gate (non-zero exit), and writes a `WebDiffExport` artifact. Runs
  anywhere — no live Apple Intelligence. Walkthrough in `docs/foundation-models-regression-demo.md`.

### Changed
- **CI trust surface** — CI now validates Foundation Models and CLI WebVisualizer exports,
  smoke-tests the browser uploader with Playwright, and makes the ThreadSanitizer concurrency
  suite blocking after a green run.
- **GitHub Actions runtime hygiene** — updated `actions/setup-node` and `gitleaks-action`
  to Node 24-backed major versions to avoid Node 20 deprecation annotations.
- **Public claims discipline** — refreshed platform, benchmark, CloudTraceStore accounting,
  and WebVisualizer command docs so public statements line up with executable checks.

## [0.2.0] - 2026-07-06

### Added
- **Content-aware redaction** — `FMRedactor` masks sensitive substrings *inside* a field
  (SSN, email, …) via regex rules, set on `FMRedactionPolicy.redactor`. Masking runs
  before the field's mode and is deterministic, so live/post-hoc capture stay byte-equal
  and same-rule runs still diff equal; a masked field is a distinct identity from an
  unmasked capture (different content). Includes a `.commonPII` preset; invalid patterns
  are skipped, never fatal. Default `nil` = exact prior behavior.
- **Payload-value queries** — `TraceQueryDSL.matching(step:where:)` filters runs by event
  payload *content* (`score < 0.5`, `approved == false`), not just which steps ran —
  closing the biggest query gap vs. Langfuse/LangSmith. The predicate is a Swift closure
  evaluated in-process, so the in-memory and SQLite stores agree by construction (SQLite
  hydrates a candidate superset, then applies the same evaluator); it's unsupported by the
  cloud query (encoding throws rather than silently dropping the filter). Also adds
  `TraceQueryDSL.excluding(_:)` to negate a sub-query.
- **`record(_:derivedFrom:)`** — records an event and wires its lineage edge(s) in one
  call (single parent or an array; custom `TraceEdgeType`, default `.derivedFrom`), on
  both `DProvenanceKit` (ambient run) and `ActiveTraceRun`. The shipped
  `lineage`/`impact`/`explain` graph is now reachable without manual UUID bookkeeping.
- **OTel lineage export** — lineage edges now surface in the OTLP export as
  `dpk.derived_from` (comma-joined direct-parent event ids) + `dpk.derived_from.type` on
  the derived event's span/span-event, with `dpk.event_id` on every event as the join
  key. Attributes carry 100% of edges regardless of gen_ai promotion, chunking, or
  cross-run references. The store `export` convenience fetches edges and is fault-tolerant
  (a store that can't traverse — e.g. the cloud stub — degrades to no lineage rather than
  failing the export). Determinism (M7) is preserved: `dpk.derived_from` is sorted by
  source id. (OTLP span *links* for the promoted↔promoted subset are a planned follow-up.)
- **Bounded queries** — `TraceStore.queryRuns(_:limit:)` returns at most `limit` runs.
  The SQLite store pushes the bound down so it caps per-run hydration instead of
  materializing the whole result set on a large corpus.

### Changed
- **SQLite reads are isolated from writes** — the SQLite store now reads through a
  dedicated connection. Previously a query could observe the writer's uncommitted rows
  mid-transaction on the shared connection; with a separate connection, WAL gives reads
  a committed snapshot. Reads still flush the writer first, so recent records are visible.

### Fixed
- **SQLite preserves `TraceEvent.id` on read** — `getRun`/`queryRuns` were minting a fresh
  UUID for each hydrated event instead of restoring the recorded id, so id-based joins
  (and the new lineage export) wouldn't line up for SQLite-backed runs.

### Added (OTel)
- **OTel error status** — a generation or tool span whose semantics carry an
  `errorType` now exports with OTLP status `ERROR` and an `error.type` attribute, so
  error-rate dashboards can see failures. `GenAIAttributes` gains an `errorType` field,
  and the FoundationModels bridge maps `generationError` (chat failures and
  `execute_tool` failures) accordingly.
- **OTLP/HTTP gzip** — `OTLPHTTPExporter.Configuration.compression = .gzip` compresses
  the request body and sets `Content-Encoding: gzip`. Zero-dependency (wraps the OS
  Compression framework); falls back to uncompressed if compression fails. Default
  `.none` keeps the prior wire behavior.
- **`DProvenanceFoundationModelsOTel`** — a bridge target that makes FoundationModels
  traces classify as `gen_ai.*` out of the box when exported through the OTel bridge
  (operation name, provider, request model/temperature/max-tokens, and `execute_tool`
  for tool calls). Just link it; the mapping applies with no call-site change. On-device
  FoundationModels exposes no token counts, so this is classification, not cost accounting.
- **`DProvenanceKit.runReturningID(contextID:store:_:)`** — records a run and returns its
  `runID` alongside the block result, closing the Run → Record → Query → Diff loop from a
  single call. `runID` is now on the `AnyActiveTraceRun` protocol.
- **`TraceStore.getRun(id:)`** — fetch a single run by id, on the protocol and implemented
  by the in-memory and SQLite stores (the cloud stub returns nil, matching `queryRuns`).
- **`MissingSupportRule`** — a batteries-included `AnomalyRule` (a run that reached one step
  without a supporting step), so the documented anomaly-detection example compiles verbatim.
- **`Quickstart` executable** — `swift run Quickstart` prints an end-to-end trace, diff, and
  detected regression; it also compile-checks the documented public API.
- **CLI gating** — `DProvenanceKitCLI evaluate --gate [--min-f1=<value>]` exits non-zero on
  a corpus regression so it can fail a CI job; added `--help` and non-zero exit on bad args.
- **CI** — iOS device-SDK build (validates `DProvenanceUI` UIKit-only paths and the new
  bridge), a ThreadSanitizer leg over the concurrency suites, and a gated benchmark run.
- **SQLite** — index on `runs(start_time)` for recency listings; `PRAGMA busy_timeout=5000`
  so a second reader (e.g. the inspector UI) waits on WAL-checkpoint contention instead of
  failing with `SQLITE_BUSY`.

### Changed
- `record(_:)` called outside a `run { }` scope now logs a warning in DEBUG builds (it
  remains a soft no-op in release, unchanged). This was the most common onboarding trap.

### Fixed
- The flagship README anomaly-detection snippet referenced a type that shipped nowhere; it
  now uses the real `MissingSupportRule`.

## [0.1.0]

- Initial tagged release: core Run → Record → Query → Diff loop, `TraceAlignmentEngine`,
  benchmark corpus, in-memory and SQLite stores.

[Unreleased]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.11.0...HEAD
[0.11.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.10.0...0.11.0
[0.10.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.9.2...0.10.0
[0.9.2]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.9.0...0.9.2
[0.9.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.8.1...0.9.0
[0.8.1]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.8.0...0.8.1
[0.8.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.7.0...0.8.0
[0.7.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.6.1...0.7.0
[0.6.1]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.6.0...0.6.1
[0.6.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.5.0...0.6.0
[0.5.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.4.0...0.5.0
[0.4.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.3.0...0.4.0
[0.3.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.2.0...0.3.0
[0.2.0]: https://github.com/Therealdk8890/DProvenanceKit/compare/0.1.0...0.2.0
[0.1.0]: https://github.com/Therealdk8890/DProvenanceKit/releases/tag/0.1.0
