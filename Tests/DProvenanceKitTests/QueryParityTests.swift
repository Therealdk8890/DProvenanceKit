import XCTest
@testable import DProvenanceKit
import Foundation

/// Guards the contract that a `TraceQueryDSL` returns the SAME runs whether it is
/// evaluated in memory (`TraceQueryNode.evaluate`) or compiled to SQL
/// (`TraceQueryCompiler`). The two backends are independent implementations of one
/// query language; if they drift, a diff or regression query becomes
/// store-dependent — a correctness bug, not a performance detail.
///
/// Reuses the `TestEvent` type defined in `SQLiteStressTests.swift`.
final class QueryParityTests: XCTestCase {

    /// Records the *same* scenario into a fresh in-memory store and a fresh SQLite
    /// store, runs `query` against both, and returns the matched runs' contextIDs
    /// (sorted) from each. ContextIDs are used rather than runIDs because each
    /// store mints its own `runID`; the contextID is the stable, caller-controlled
    /// identity shared across both runs.
    private func matches(
        scenario: @Sendable (_ record: @escaping (TestEvent) -> Void) -> Void,
        query: TraceQueryDSL<TestEvent>,
        contextID: String = "case"
    ) async throws -> (memory: [String], sqlite: [String]) {

        // In-memory backend
        let memStore = InMemoryTraceStore<TestEvent>()
        await DProvenanceKit<TestEvent>.run(contextID: contextID, store: memStore) {
            scenario { DProvenanceKit<TestEvent>.record($0) }
        }
        let memMatched = try await memStore.queryRuns(query).map(\.contextID).sorted()

        // SQLite backend
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString + ".sqlite")
        defer { try? FileManager.default.removeItem(at: url) }
        let sqlStore = try SQLiteTraceStore<TestEvent>(fileURL: url)
        await DProvenanceKit<TestEvent>.run(contextID: contextID, store: sqlStore) {
            scenario { DProvenanceKit<TestEvent>.record($0) }
        }
        try await sqlStore.flush()
        let sqlMatched = try await sqlStore.queryRuns(query).map(\.contextID).sorted()

        return (memMatched, sqlMatched)
    }

    // MARK: - The regression this whole file exists for

    /// `.before(step:precededBy:)` means "precededBy occurs before the FIRST
    /// `step`." In `[errorDetected, stepCompleted, errorDetected]`, stepCompleted
    /// sits between the two errorDetected events, so it does NOT precede the first
    /// one — both backends must report no match.
    ///
    /// Before the compiler fix, the SQL path matched "any `step` with an earlier
    /// `precededBy`" ordered by timestamp, so it matched this run (via the second
    /// errorDetected) while the in-memory evaluator did not. This test fails on
    /// that implementation and passes once `.before` anchors to `MIN(sequence)`.
    func testBeforeAnchorsToFirstOccurrence() async throws {
        let (mem, sql) = try await matches(
            scenario: { record in
                record(.errorDetected)
                record(.stepCompleted(1))
                record(.errorDetected)
            },
            query: TraceQueryDSL<TestEvent>()
                .requiring(step: "errorDetected", precededBy: "stepCompleted")
        )
        XCTAssertEqual(mem, sql, "InMemory and SQLite disagree on .before semantics")
        XCTAssertTrue(mem.isEmpty, "stepCompleted does not precede the FIRST errorDetected")
    }

    /// `.sequence` must order by the causal `sequence`, not wall-clock time. Events
    /// recorded in a tight burst can share a timestamp; a timestamp-chained join
    /// then finds no strictly-increasing path and wrongly reports no subsequence,
    /// while the in-memory evaluator (sequence-ordered) finds it. Recording the
    /// three steps back-to-back makes a tie likely; the assertion is on agreement,
    /// so it holds regardless of whether a tie actually occurs on a given run.
    func testSequenceUsesCausalOrderNotTimestamp() async throws {
        let (mem, sql) = try await matches(
            scenario: { record in
                record(.processStarted)
                record(.errorDetected)
                record(.processFinished)
            },
            query: TraceQueryDSL<TestEvent>()
                .requiring(sequence: ["processStarted", "errorDetected", "processFinished"])
        )
        XCTAssertEqual(mem, sql, "InMemory and SQLite disagree on .sequence ordering")
        XCTAssertEqual(mem, ["case"], "The declared subsequence is present in causal order")
    }

    // MARK: - Broad guard against future drift

    /// All eight truth assignments exercise compound queries across multiple runs.
    /// Every run has a marker so the all-false case is persisted by both stores.
    func testNestedBooleanQueriesPreserveGrouping() async throws {
        let memStore = InMemoryTraceStore<TestEvent>()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString + ".sqlite")
        defer { try? FileManager.default.removeItem(at: url) }
        let sqlStore = try SQLiteTraceStore<TestEvent>(fileURL: url)
        let stores: [any TraceStore<TestEvent>] = [memStore, sqlStore]

        for mask in 0..<8 {
            for store in stores {
                await DProvenanceKit<TestEvent>.run(contextID: "mask\(mask)", store: store) {
                    DProvenanceKit<TestEvent>.record(.stepCompleted(0))
                    if mask & 1 != 0 { DProvenanceKit<TestEvent>.record(.processStarted) }
                    if mask & 2 != 0 { DProvenanceKit<TestEvent>.record(.errorDetected) }
                    if mask & 4 != 0 { DProvenanceKit<TestEvent>.record(.processFinished) }
                }
            }
        }

        let a = TraceQueryDSL<TestEvent>().requiring(step: "processStarted")
        let b = TraceQueryDSL<TestEvent>().requiring(step: "errorDetected")
        let both = a.requiring(step: "errorDetected")
        let queries: [(name: String, query: TraceQueryDSL<TestEvent>, masks: [Int])] = [
            ("A OR (B AND C)", a.or(b.requiring(step: "processFinished")), [1, 3, 5, 6, 7]),
            ("NOT (A AND B)", TraceQueryDSL<TestEvent>().excluding(both), [0, 1, 2, 4, 5, 6]),
            ("NOT missing A", TraceQueryDSL<TestEvent>().excluding(.init().missing(step: "processStarted")), [1, 3, 5, 7]),
            ("A OR missing B", a.or(.init().missing(step: "errorDetected")), [0, 1, 3, 4, 5, 7]),
            ("A AND NOT (B OR C)", a.excluding(b.or(.init().requiring(step: "processFinished"))), [1]),
            ("NOT NOT (A AND B)", TraceQueryDSL<TestEvent>().excluding(.init().excluding(both)), [3, 7]),
            ("(A OR B) AND C", a.or(b).requiring(step: "processFinished"), [5, 6, 7]),
        ]

        for (name, query, masks) in queries {
            let expected = masks.map { "mask\($0)" }
            let memory = try await memStore.queryRuns(query).map(\.contextID).sorted()
            let sqlite = try await sqlStore.queryRuns(query).map(\.contextID).sorted()
            XCTAssertEqual(memory, expected, "Unexpected in-memory result for \(name)")
            XCTAssertEqual(sqlite, expected, "SQL grouping changed the meaning of \(name)")
        }
    }

    /// Every operator, over one shared scenario, must agree across both backends.
    /// Extend `queries` whenever a new operator or edge case is added.
    func testOperatorParityMatrix() async throws {
        let scenario: @Sendable (_ record: @escaping (TestEvent) -> Void) -> Void = { record in
            record(.processStarted)
            record(.stepCompleted(1))
            record(.errorDetected)
            record(.stepCompleted(2))
            record(.processFinished)
        }

        let queries: [(name: String, query: TraceQueryDSL<TestEvent>)] = [
            ("contains",     TraceQueryDSL<TestEvent>().requiring(step: "errorDetected")),
            ("contains-miss",TraceQueryDSL<TestEvent>().requiring(step: "rollback")),
            ("missing",      TraceQueryDSL<TestEvent>().missing(step: "rollback")),
            ("missing-hit",  TraceQueryDSL<TestEvent>().missing(step: "errorDetected")),
            ("after",        TraceQueryDSL<TestEvent>().requiring(step: "processStarted", followedBy: "processFinished")),
            ("after-miss",   TraceQueryDSL<TestEvent>().requiring(step: "processFinished", followedBy: "processStarted")),
            ("before",       TraceQueryDSL<TestEvent>().requiring(step: "errorDetected", precededBy: "processStarted")),
            ("before-miss",  TraceQueryDSL<TestEvent>().requiring(step: "processStarted", precededBy: "errorDetected")),
            ("sequence",     TraceQueryDSL<TestEvent>().requiring(sequence: ["processStarted", "errorDetected", "processFinished"])),
            ("sequence-miss",TraceQueryDSL<TestEvent>().requiring(sequence: ["processFinished", "processStarted"])),
            ("and",          TraceQueryDSL<TestEvent>().requiring(step: "errorDetected").missing(step: "rollback")),
        ]

        for case let (name, query) in queries {
            let (mem, sql) = try await matches(scenario: scenario, query: query)
            XCTAssertEqual(mem, sql, "Backend divergence on query: \(name)")
        }
    }
}
