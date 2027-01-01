---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/await-verify-pass.mjs", "we:scripts/conveyor/await-verify-loop.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/conveyor/__tests__/await-verify-pass.test.mjs", "we:scripts/conveyor/__tests__/await-verify-loop.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a required parameterized regression test covering each retry branch with unknown and non-owne… (from web-everything/web-everything#8282 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/await-verify-pass.mjs:735` — Add a required parameterized regression test covering each retry branch with unknown and non-owned requests, asserting no counter changes or external request.
2. `we:scripts/conveyor/await-verify-loop.mjs:106` — Add a required regression test whose pass implementation consumes the supplied reader in both phases and whose underlying reader returns changing answers.
3. `we:scripts/operations/review-job.mjs:1177` — Add a required fault-injection regression test with recordDiscardedRedTeam throwing, asserting preservation of the deferred result and requeue behavior.
4. `we:scripts/conveyor/await-verify-pass.mjs:735` — Make the re-run test table-driven over every branch that calls io.rerequest, or route all re-runs through one helper that asks first, with a check:standards rule that forbids a direct io.rerequest call in the pass.
5. `we:scripts/operations/review-extra-seats.mjs:2657` — Add a runExtraSeatsCli seats-finish case with owner 'ours' for the flags and a loop file and pass that both name another number; assert status 'discarded' and no appended row.
6. `we:scripts/conveyor/await-verify-pass.mjs:1226` — Add a case to 'the lane copy of a wait' with a matching record in a directory outside poolRoot and assert that the file remains; better, a table test that runs every lane-taking port against an outside path.
7. `we:scripts/operations/review-job.mjs:1179` — Add a row to 'a speculative red team whose finish is skipped' where recordDiscardedRedTeam throws, asserting that the result is still returned and spend.status is 'error'.
8. `we:scripts/conveyor/await-verify-pass.mjs:663` — Add a not-ours case with pendingResume.kind 'infra' that asserts the stored record is gone, and assert the readOwner call count per request in the slot admission test.
9. `we:scripts/conveyor/await-verify-pass.mjs:1228` — Keep the original mark time in a separate field the daemon never changes and compare on it, with a test that refreshes requestedAt in the store before the clear.
10. `we:scripts/conveyor/await-verify-loop.mjs:106` — Add a deterministic test with repeated requests across admission and both pass phases, asserting reader forwarding and exactly one underlying owner read.
11. `we:scripts/conveyor/await-verify-pass.mjs:735` — Add parameterized tests covering each specialized retry action and both rejected owner outcomes, asserting effect suppression and unchanged attempt counters.
12. `we:scripts/operations/review-job.mjs:1177` — Add a deterministic throwing-recorder test asserting decision 'finish', preservation of deferredByGuard, and an error spend result.
13. `we:scripts/conveyor/await-verify-pass.mjs:735` — Add parameterized named tests for all three branches and a mutation gate that removes each ownership check and requires its corresponding test to fail.
14. `we:scripts/operations/review-job.mjs:1177` — Add a throwing-dependency regression test and require it to fail when the recovery catch is removed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8282@04a62c0162c641926cb8a9ca11fb91584b29e1d1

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
