---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs", "we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Use an otherwise-valid ledger padded past 64 KiB, and inject a readSync spy through attemptFs tha… (from web-everything/web-everything#7601 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:225` — Use an otherwise-valid ledger padded past 64 KiB, and inject a readSync spy through attemptFs that asserts total requested bytes are at most 65537. Add a review lens: each negative fixture must be valid except for the property under test.
2. `we:scripts/conveyor/orphan-fix-round.mjs:432` — Add a named test with one trusted re-dispatched marker on the thread and a throwing postComment, asserting exactly one more launch and then escalation. Require every ledger-semantics ruling to have a named Acceptance case.
3. `we:scripts/conveyor/orphan-fix-round.mjs:393` — Add a table-driven test that corrupts one claim field at a time (host, namespace, owner, path, runnerStart, runnerArgv) and expects escalation with no launch, plus a ledger with a mismatched resource.
4. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1930` — Add a dispatchFix case with wrapFix true and a launchWrapped that throws {notApplied: true, code: 'WORKER_LAUNCH_REFUSED'}, expecting launchUncertain to be empty. Require one case per disjunct of a proof predicate.
5. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs` — Add a gate that fails when a test or soak calls runOrphanFixRoundPass without either attemptRoot or a scratch WE_COORDINATION_ROOT. Attach the replay transcripts to the PR.
6. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:214` — Use a valid ledger padded past 64 KiB and assert through the injected attemptFs.readSync that total requested bytes are at most 65537. A durable gate would be a mutation check that each named guard line reddens a test.
7. `we:scripts/conveyor/orphan-fix-round.mjs:412` — Add a test with one trusted and one untrusted historical marker, no ledger and failing posts, asserting exactly one further launch. Require every ruling in a prep to map to a named test.
8. `we:scripts/conveyor/orphan-fix-round.mjs:477` — Add a test that omits attemptRoot, points WE_COORDINATION_ROOT at scratch, and asserts the ledger appears in <root>/orphan-redispatch-attempts across two passes. The current module mock of resolveCoordinationRoot already allows this.
9. `we:scripts/conveyor/orphan-fix-round.mjs:392` — Add table cases with a foreign host and a foreign namespace, plus an otherwise valid ledger with a wrong version and a wrong resource, each expecting escalation and no launch.
10. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:71` — A test setup guard that fails any test or soak process which resolves the real coordination root.
11. `we:scripts/conveyor/orphan-fix-round.mjs:443` — Route every error-derived string bound for a PR comment through one sanitiser that strips control characters and home-directory paths, enforced by a lint on comment builders.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7601@13b2cdf7103580ca53ae9edeebea615740b906f3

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
