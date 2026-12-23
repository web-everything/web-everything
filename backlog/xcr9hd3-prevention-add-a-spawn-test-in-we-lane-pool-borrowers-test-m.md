---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-borrowers.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-borrowers.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a spawn test in we:lane-pool-borrowers.test.mjs whose preload makes realpathSync.native throw… (from web-everything/web-everything#7939 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:5294` — Add a spawn test in we:lane-pool-borrowers.test.mjs whose preload makes `realpathSync.native` throw EACCES for the borrower places, then assert that trim reports `lookFailed` containing 'borrower places unreadable' with `removed: []`, and that remove exits 1 with both lanes in place. For the whole class, add a mutation gate on lane-removal code that flips each fail-closed catch to its permissive value and requires a red test.
2. `we:scripts/lib/lane-borrowers.mjs` — Use an explicitly capped read and add a deterministic test that grows the file after the size check and asserts that at most the cap plus one detection byte is read.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7939@53c752edb245190fca67c7c4ab398ce40c2cbaed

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
