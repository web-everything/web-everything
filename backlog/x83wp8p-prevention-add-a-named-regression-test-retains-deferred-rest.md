---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a named regression test, 'retains deferred restoration after a transformed limit change', to… (from web-everything/web-everything#8297 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/genWrapper.mjs:762` — Add a named regression test, 'retains deferred restoration after a transformed limit change', to we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs and the standard test gate, asserting final max=100/value=50 for the sequence above.
2. `we:scripts/gen-wrapper/genWrapper.mjs:742` — Add 'rewrites an edited retained property when restoration moves it' to we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs: edit value from 5 to 9, omit a property whose reset changes value to 0, and assert value becomes 5; gate it in the standard suite.
3. `we:scripts/gen-wrapper/genWrapper.mjs:713` — Add the direct sequence as a test case. For the class: a mutation check over the lines of we:scripts/gen-wrapper/genWrapper.mjs changed in a PR that fails when a removed condition reddens no test.
4. `we:scripts/gen-wrapper/genWrapper.mjs:742` — Add that combined sequence as a test case. For the class: the same mutation check on changed conditions in we:scripts/gen-wrapper/genWrapper.mjs, where each half of an `||` must redden a named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8297@cac29d8b593c4821f1f0cbef2ddb8a22705d4fec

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
