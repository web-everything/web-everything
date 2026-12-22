---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/forge-exec-run.mjs", "we:scripts/readiness/forge-remote-health.mjs", "we:scripts/readiness/forge-telemetry.mjs", "we:scripts/readiness/__tests__/forge-client-controls.test.mjs", "we:scripts/readiness/__tests__/forge-exec-run.test.mjs", "we:scripts/readiness/__tests__/forge-remote-health.test.mjs", "we:scripts/readiness/__tests__/forge-telemetry.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Spy on FileHandle.prototype.sync (or route both syncs through one injectable function that perfor… (from web-everything/web-everything#7911 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/forge-exec-run.mjs:1051` — Spy on FileHandle.prototype.sync (or route both syncs through one injectable function that performs the sync) and assert it was called before the rename or return. As a class gate, require that deleting the guarded line reddens the test named for it.
2. `we:scripts/readiness/forge-remote-health.mjs:134` — Add a case with a transport error on read one, ping true and exit 254 on read two, asserting reason 'telemetry-unreadable'. A changed-line coverage gate on this file would flag the unexercised assignment.
3. `we:scripts/readiness/forge-exec-run.mjs:1069` — Add a test that makes a listed record vanish before the read (for example a mocked readdir with an extra record name) and asserts empty stderr.
4. `we:scripts/readiness/forge-telemetry.mjs:36` — Add table rows for two report lines, an oversized count, and `{code:1, killed:true}`.
5. `we:scripts/readiness/forge-exec-run.mjs:1067` — Add a reaper test with a skipped 97 record and decide the intended behaviour; when changing a producer from all-or-nothing to partial output, list each consumer that infers something from absence.
6. `we:scripts/readiness/forge-exec-run.mjs:1809` — Make the seam wrap the operation: inject a sync function that defaults to `handle => handle.sync()`, or spy on FileHandle.prototype.sync, and assert it was called for the file and the folder. As a gate, add a mutation check that deletes each `.sync()` line in we:scripts/readiness/forge-exec-run.mjs and requires a named test to redden.
7. `we:scripts/readiness/forge-remote-health.mjs:134` — Add a we:forge-health-fresh.test.mjs case: a transport error, ping true, then an error with answered=true, expecting reason telemetry-unreadable and the second read's detail. A changed-line mutation gate on scripts/readiness would catch the whole class.
8. `we:scripts/readiness/forge-exec-run.mjs:1069` — Add a test that makes a listed record return ENOENT on open, for example a dangling name injected through a readdir seam, and asserts that stderr has no telemetry-skipped line. The same changed-line mutation gate would flag it automatically.
9. `we:scripts/readiness/forge-exec-run.mjs:1050` — Observe or replace the actual sync operation, and add a deterministic mutation check requiring these named tests to fail when either sync call is removed.
10. `we:scripts/readiness/__tests__/forge-client-controls.test.mjs` — Add a deterministic mutation gate requiring the named durability tests to fail when either real sync call is removed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7911@df6554f24639b091ac9b3f0b2de3794b10e72913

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
