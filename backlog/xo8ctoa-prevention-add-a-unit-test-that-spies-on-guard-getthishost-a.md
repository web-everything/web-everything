---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/daemon-host-gate-dryrun.mjs", "we:scripts/operations/__tests__/daemon-host-gate-dryrun.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Add a unit test that spies on guard.getThisHost and asserts every call passes create:false. Also… (from web-everything/web-everything#7782 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/daemon-host-gate-dryrun.mjs:129` — Add a unit test that spies on guard.getThisHost and asserts every call passes create:false. Also add one that deletes host-id between lstat and getThisHost (an fs.lstatSync stub that unlinks after returning) and asserts nothing appears under HOME. More generally, a review lens or check:standards rule could require each HGD-style 'uses X' clause to name its defending test.
2. `we:scripts/operations/daemon-host-gate-dryrun.mjs:13` — Add a deterministic CLI regression test asserting exactly ['bindings'] when the flag is omitted and ['bindings', 'uuid'] when explicitly requested; require a declaration-default mutation to fail that test.
3. `we:scripts/operations/__tests__/daemon-host-gate-dryrun.test.mjs` — Add a deterministic test named 'ignores conflicting global and system Git configuration' in web-everything/web-everything:we:scripts/operations/__tests__/daemon-host-gate-dryrun.test.mjs, asserting an untracked-only checkout remains dirty; require mutations removing each isolation setting to fail its corresponding assertion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7782@33e4af5fceb10dc19b978d9890033adc53116fbb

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
