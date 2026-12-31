---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/app-shell-harness-contract.md", "we:conformance-vectors/press-area-harness-contract.md", "we:conformance-vectors/__tests__/drawer.fixture.ts", "we:conformance-vectors/copy-button-harness-contract.md", "we:conformance-vectors/copy-button.vectors.ts", "we:conformance-vectors/__tests__/file-field.fixture.ts", "we:conformance-vectors/__tests__/copy-button.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic observer test that snapshots all three scroll positions and focus, reads each… (from web-everything/web-everything#8261 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/app-shell-harness-contract.md:88` — Add a deterministic observer test that snapshots all three scroll positions and focus, reads each affected key, and asserts exact restoration.
2. `we:conformance-vectors/press-area-harness-contract.md:106` — Add a deterministic driver-status test that injects each unavailable capability and asserts a not-run result with a reason.
3. `we:conformance-vectors/__tests__/drawer.fixture.ts:199` — Add a parameterized test for all four drawn/announced boolean combinations, requiring the sentinel for both disagreements.
4. `we:conformance-vectors/copy-button-harness-contract.md:104` — Add deterministic observer tests using distinct event objects and reversed delivery order, alongside the same-object part-first passing case.
5. `we:conformance-vectors/copy-button.vectors.ts:413` — Add a case that changes the kind and then answers with success, expecting `events: [ok]`, plus a sample that leaks only on success. As a general gate: every case family that uses a secret must observe `events` for both a yes and a no answer.
6. `we:conformance-vectors/__tests__/file-field.fixture.ts:385` — Add a faulty sample that writes a forbidden size with a minus in a case that has a size in `noText` or `notSaid`, with its line in the contract. Making `anySize` a required argument would also stop the default from being used silently.
7. `we:conformance-vectors/__tests__/file-field.fixture.ts:398` — Add a faulty sample that announces the size twice, once with a minus and once without, with a line for `politely` in `fault-said-once-while-in-field`.
8. `we:conformance-vectors/app-shell-harness-contract.md:88` — Give the model a scroll place that `scrollPage` sets, and add a check that a case which changes the header after a `read` has a `scrollPage` step between them.
9. `we:conformance-vectors/press-area-harness-contract.md:106` — Give the press area a report function like copy-button's `reportVector`, with a test that a case with `otherPointer` or `by` and no read-back of the four values is reported as not run. A shared check could require this of every suite whose contract says 'never as passed'.
10. `we:conformance-vectors/app-shell-harness-contract.md:88` — Add a deterministic driver conformance test that checks scroll positions and focus around each scrolling observation and fails when restoration is omitted.
11. `we:conformance-vectors/press-area-harness-contract.md:107` — Add a parameterized driver conformance test that fails each setup prerequisite and asserts a not-run result with a reason, never a pass.
12. `we:conformance-vectors/app-shell-harness-contract.md:88` — Add a deterministic driver contract test that records distinct scroll positions and focus, performs each scrolling observation, and asserts exact restoration before another key and the next step.
13. `we:conformance-vectors/press-area-harness-contract.md:106` — Add parameterized driver contract tests for setup failure, media-query readback failure, and unavailable mouse or touch input, asserting not-run status with a reason and never passed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8261@58fa16523ca880f563c1e24ca888dd923d278587

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
