---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/mirror-sync.mjs", "we:scripts/lib/__tests__/mirror-sync.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add a deterministic real-Git regression test in we:scripts/lib/__tests__/mirror-sync.test.mjs tha… (from web-everything/web-everything#7928 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/mirror-sync.mjs:80` — Add a deterministic real-Git regression test in we:scripts/lib/__tests__/mirror-sync.test.mjs that supplies more than one batch per due cycle and asserts pack-file growth across four cycles against the intended bound.
2. `we:scripts/lib/mirror-sync.mjs:76` — In the 'due' test's onPack hook, also assert that mirror-sync.lock exists, and that a nested syncMirror call returns 'locked'. For the class: a mutation gate on the changed lines of lease-holding modules.
3. `we:scripts/lib/mirror-sync.mjs:142` — Save lastSyncAt before packing, and add a test that the summed Git timeouts of one syncMirror call fit within the health-watch kill deadline, or that packing is skipped when too little time remains.
4. `we:scripts/lib/__tests__/mirror-sync.test.mjs:404` — Make the batch size an injectable syncMirror parameter and test it with a handful of files. For the class: a per-test duration ceiling in the unit suite, checked from the reporter's durations, since the vitest timeout did not stop this synchronous test.
5. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Make this named test delete exactly one batch across both calls, assert one loose object remains, and assert lastPackAt advances; add a boundary case where fewer than one batch disappears.
6. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Add a deterministic real-Git integration test that counts pack files across simulated default-interval ticks with a multi-batch backlog, and reconcile the promised bound with its result.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7928@77aab3baa78ed42c4c47159e3b4c34d5317d1ea8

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
