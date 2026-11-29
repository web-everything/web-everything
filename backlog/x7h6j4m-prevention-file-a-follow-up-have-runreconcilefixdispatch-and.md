---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs", "we:scripts/conveyor/soak/breaks/orphan-guard-bounded-per-pr.mjs", "we:scripts/conveyor/soak/breaks/__tests__/orphan-guard-bounded-per-pr.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — File a follow-up: have runReconcileFixDispatch and dispatchFix tag every throw raised before the… (from web-everything/web-everything#7601 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/orphan-fix-round.mjs:493` — File a follow-up: have runReconcileFixDispatch and dispatchFix tag every throw raised before the first resume or spawn with launchNotStarted:true, have defaultRedispatch honour it, and add a test that a staleness or reconcile throw stays retryable.
2. `we:scripts/conveyor/orphan-fix-round.mjs:354` — Use an otherwise valid ledger padded past 65536 bytes with whitespace, and inject attemptFs.readSync to assert the total bytes requested is at most 65537. File as a test card; a mutation check on guard lines would catch the class.
3. `we:scripts/conveyor/orphan-fix-round.mjs:366` — File a test: history holds one trusted orphan-guard 're-dispatched' marker and every post fails; expect exactly one more launch and then escalation, both with no ledger and with a ledger at confirmed:0.
4. `we:scripts/conveyor/orphan-fix-round.mjs:322` — File table-driven tests with one otherwise valid ledger or claim per rejected field, so each condition is the only reason to hold.
5. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs` — File a test-harness guard that fails any test or soak run writing under the real coordination root.
6. `we:scripts/conveyor/orphan-fix-round.mjs:393` — Add a lint or check:standards rule that forbids interpolating e.message into text passed to a comment builder; use e.code or a shared public-safe formatter. Add a test asserting the posted body contains no attemptRoot path.
7. `we:scripts/conveyor/orphan-fix-round.mjs:495` — Have runReconcileFixDispatch tag errors thrown before the first resume or dispatch with launchNotStarted:true, honour it in the guard, and add a named test for a stale-main throw staying retryable.
8. `we:scripts/conveyor/orphan-fix-round.mjs:346` — Use a valid JSON ledger padded past 64 KiB and assert the total bytes requested through attemptFs.readSync is at most 65537; a mutation check on guard lines would catch the class.
9. `we:scripts/conveyor/orphan-fix-round.mjs:321` — Add a parameterised test that varies one lock field at a time (host, namespace, owner, path, missing stamp) and asserts decision 'escalate'.
10. `we:scripts/conveyor/orphan-fix-round.mjs:359` — Add a table-driven test with one otherwise-valid ledger per invalid field, plus a case where the ledger count is lower than the trusted marker count.
11. `we:scripts/conveyor/soak/breaks/orphan-guard-bounded-per-pr.mjs:13` — Add a soak-harness gate that points HOME and WE_COORDINATION_ROOT at scratch and fails if anything is written to the default coordination path.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7601@8d1881d5d38c47ce69f4b0beba97ec8fa7a18ee7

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
