---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/mirror-sync.test.mjs", "we:scripts/lib/mirror-sync.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Make the second callback preserve the remaining object, assert that object still exists, and requ… (from web-everything/web-everything#7928 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/mirror-sync.test.mjs:481` — Make the second callback preserve the remaining object, assert that object still exists, and require this named test to fail when the completion threshold is changed to require zero remaining objects.
2. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Add a deterministic real-Git integration test that exercises backlogged due cycles and retries across a simulated day and asserts the number of newly created pack files.
3. `we:scripts/lib/mirror-sync.mjs:89` — Add a named test that exhausts the budget during the fetch and asserts the objects directory is never read (inject or spy on the lister). For the class, add a mutation gate over changed guard lines that fails when removing a guard reddens no test.
4. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Make the mock remove exactly one batch across both calls, assert one loose object remains alongside lastPackAt advancing, and add a targeted mutation check that rejects a zero-remaining requirement.
5. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Add a deterministic real-Git regression test that counts new pack files across four due cycles with a multi-batch backlog.
6. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Capture a named infrastructure acceptance test with a specified ingestion workload and an automated next-day loose-byte threshold assertion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7928@c96124ab4b2b8b367822af0edbd4bf809bc79308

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
