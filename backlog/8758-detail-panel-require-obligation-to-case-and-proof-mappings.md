---
bornAs: x410529
kind: story
size: 5
status: open
scope: ["we:scripts/check-standards.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/check-standards-rules-conformance-gates.test.mjs", "we:conformance-vectors/detail-panel.coverage.json", "we:conformance-vectors/detail-panel-harness-contract.md"]
dateOpened: "2026-12-24"
tags: []
---

# Detail panel: require obligation-to-case and proof mappings

The advisory review of web-everything/web-everything#7965 requests deterministic prevention for gaps between detail-panel promises and conformance evidence. Planned names do not prove behavior. Add a coverage inventory and a standards check that distinguishes planned, implemented and proven cases, with device and reader verification recorded separately.

The implementation cases and their observable outcomes belong to [we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md](8759-detail-panel-the-conformance-cases-still-to-come.md). This card owns the prevention guard requested by the correctness, security, simplicity, codex-correctness and agy-correctness advisory lenses; filing it does not implement that guard or the cases.

## Deliverables

- Add an obligation inventory in `we:conformance-vectors/detail-panel.coverage.json`. Give each clause of DP-1 to DP-12, shared PP-3 to PP-5/RV-11, RV-6 to RV-8 link behavior and each public API/styling member its own entry. Include the meaning of reader-facing words. Map each entry to a repository-qualified suite or driver test file, a full named case, its expected observable assertion, and its planned/implemented/proven state. Record device/emulator or reader verification when required.
- Extend `we:scripts/check-standards-rules.mjs` and wire the check into `we:scripts/check-standards.mjs`. Reject missing obligations, unknown states, missing case names or observations, unreadable evidence and claims beyond the evidence. An implemented case must actually exist with steps and assertions. A proven case additionally needs a passing candidate run and a demonstrated faulty-sample failure for that same case and observation, with source revision and driver identity. Structural vector validation alone is never such proof.
- Parse each entry under "Not graded" in any harness contract that names a backlog card. Require an explicit mapping to a named case group on that card, or an explicit "deliberately not planned" disposition and reason. Missing or unreadable cards and unknown groups fail. Seed this wiring with the detail-panel contract and all nine groups of its implementation card, including links, gestures, shared rules and words. Do not silently remove an obligation because its not-graded entry disappears.
- Report planned, implemented, proven, device-verified and reader-verified coverage separately. An absent device result remains unchecked; a scripted dialog close cannot satisfy platform Back or screen-reader dismissal. Never describe completion of a planned group as conformance proof.

## Acceptance

- [A1] **Executable**: planned `inventory/missing-obligation`, `inventory/unknown-state`, `inventory/missing-observation` and `inventory/missing-api-member` cases in `we:scripts/__tests__/check-standards-rules-conformance-gates.test.mjs` reject incomplete inventories and name the missing obligation. A complete inventory with explicitly planned entries passes without claiming those entries are proven.
- [A2] **Executable**: planned `proof/no-faulty-failure`, `proof/wrong-case-or-revision`, `proof/unreadable-evidence` and `proof/valid-paired-runs` cases in that test file reject unsupported proof claims and accept matching positive/negative evidence. Include a case whose structural suite check passes while its faulty implementation also passes; the guard must refuse to count it as proven.
- [A3] **Executable**: planned `not-graded/missing-group`, `not-graded/missing-card`, `not-graded/explicitly-unplanned` and `not-graded/detail-panel-wiring` cases in that test file exercise the actual standards entry point on fixture contracts/cards. Omit the links group while leaving all other groups intact: the check fails naming links. Accept an explicit deliberately-unplanned entry with a reason while reporting it as uncovered.
- [A4] **Executable**: planned `verification/scripted-close-is-not-device-proof` and `verification/reader-check-not-structural-proof` cases in that test file retain unchecked device/reader states without sufficient evidence. Check that reports never merge those states into proven automated coverage.
- [A5] **Executable**: planned `inventory/unreadable-oversized-or-outside-root` in that test file rejects unreadable inputs, inventories over 1 MiB and evidence paths outside the declared repository roots. Print the limit and required split or path correction; never truncate an input or treat a read error as empty evidence.

## Non-goals

- [N1] Implementing the detail-panel runtime or the interaction cases owned by the implementation card.
- [N2] Inferring behavioral correctness from test names, manifest presence or structural suite validation.

## Edge cases this change must handle

1. **Untrusted text:** read names and evidence as data, never commands; reject evidence paths escaping the declared repository roots.
2. **Truncated reads:** reject oversized inputs explicitly; do not grade only a prefix or return empty-on-error.
3. **Shared state files:** read-only check; consume evidence tied to a source revision rather than mutable latest-result claims.
4. **Fail closed:** unsupported proof is an error; an explicitly planned or deliberately unplanned obligation remains visibly uncovered.
5. **Identity scoping:** bind paired run evidence to the same case, observation, source revision and driver.
6. **State over time:** invalidate proven claims when their source revision or driver changes until new paired evidence is supplied.
7. **Who wrote it:** fabricated expected values returned by a driver are not observations; require independent faulty-sample discrimination.

## Ready to start (2026-12-25)

- Gets: a list of every detail panel promise, showing which test covers it and whether it is planned, written, proven, device-checked or reader-checked. A promise with no test fails the standards check.
- Files: we:conformance-vectors/detail-panel.coverage.json (new), we:scripts/check-standards-rules.mjs, we:scripts/check-standards.mjs, we:scripts/__tests__/check-standards-rules-conformance-gates.test.mjs, we:conformance-vectors/detail-panel-harness-contract.md
- Test: the named cases of acceptance A1 to A5 on the card (inventory/..., proof/..., not-graded/..., verification/...) in the test file above, then npm run check:standards.
- Waits for: nothing. The check files are shared, so check for other work on them before starting.

## Checked 2026-12-25: still open

The detail panel's cases and coverage list are on main (web-everything#8039). This card's own deliverable is not: we:scripts/check-standards.mjs does not read the coverage list, and the named cases of A1 to A5 do not exist.
