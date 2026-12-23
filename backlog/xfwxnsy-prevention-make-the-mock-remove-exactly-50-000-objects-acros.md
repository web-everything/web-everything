---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/mirror-sync.test.mjs", "we:scripts/lib/mirror-sync.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Make the mock remove exactly 50,000 objects across both calls, assert that one loose object remai… (from web-everything/web-everything#7928 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Make the mock remove exactly 50,000 objects across both calls, assert that one loose object remains, and assert that lastPackAt advances; include this boundary test in the unit-test gate.
2. `we:scripts/lib/__tests__/mirror-sync.test.mjs` — Add a deterministic real-Git test with a multi-batch backlog that counts pack files across a default 24-hour scheduling window.
3. `we:scripts/lib/mirror-sync.mjs:88` — Add a test in which the fetch exhausts the budget and assert that the objects directory is never read (for example, spy on readdirSync). For the class, run a mutation gate over changed guard lines that fails when removing a guard statement reddens no test.
4. `(no file cited)` — Add a named scheduled acceptance check that records loose-object bytes after 24 hours and fails above the stated threshold.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7928@95d563e861421dc27ee652926252ed95a7c54f81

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
