---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs", "we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/soak/breaks/orphan-guard-bounded-per-pr.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/soak/breaks/__tests__/orphan-guard-bounded-per-pr.test.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Use a valid, otherwise-acceptable ledger padded past 64 KiB and assert the bytes requested throug… (from web-everything/web-everything#7601 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:196` — Use a valid, otherwise-acceptable ledger padded past 64 KiB and assert the bytes requested through the injected attemptFs.readSync. Require a remove-the-guard mutation run for each bound.
2. `we:scripts/conveyor/orphan-fix-round.mjs:432` — Add a case with one historical marker, an empty or lower ledger and failing marker posts, asserting exactly one further launch before escalation.
3. `we:scripts/conveyor/orphan-fix-round.mjs:400` — Table-drive the claim test with one row per conjunct (other host, other namespace, missing runnerStart, missing runnerArgv), each expecting escalate.
4. `we:scripts/conveyor/soak/breaks/orphan-guard-bounded-per-pr.mjs:13` — Set a scratch WE_COORDINATION_ROOT in the shared test and soak setup, or fail any test-environment resolution of the real coordination root.
5. `we:scripts/conveyor/orphan-fix-round.mjs:346` — Follow-up: have the dispatcher report confirmed dispatch and stopped-fork status separately, with a test that a confirmed cold launch after a confirmed stop is counted and announced.
6. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:2696` — Widen the annotated region to the whole of dispatchFix (or wrap the pre-try steps), with a test that a throwing acquireClaim yields an empty launchUncertain.
7. `we:scripts/conveyor/orphan-fix-round.mjs:397` — Defer once on an entry-less lock younger than a short grace, with a test using the existing afterMkdir seam.
8. `we:scripts/conveyor/orphan-fix-round.mjs:418` — Test with an oversized but otherwise valid ledger (valid JSON padded with whitespace) and assert through the injected attemptFs.readSync that at most 65537 bytes are requested; add a review rule that bounded-read tests assert the read range.
9. `we:scripts/conveyor/orphan-fix-round.mjs:383` — Add an it.each that falsifies one holder field at a time (host, namespace, owner, path, runnerStart, runnerArgv) with alive=true and asserts escalation; a changed-line mutation check would catch this class deterministically.
10. `we:scripts/conveyor/orphan-fix-round.mjs:402` — Add named cases: a trusted historical marker with no ledger counts toward the cap; an untrusted marker does not; a well-formed ledger with the wrong resource holds. A changed-line mutation check would catch the class.
11. `we:scripts/conveyor/orphan-fix-round.mjs:442` — Post only the error code (e.code) in the public reason and log the full message locally; better, have the shared gh comment writer reject or redact bodies containing the home directory, with a test for it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7601@5b606effdab939b9d20aaf7ba1f84b18277d7f50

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
