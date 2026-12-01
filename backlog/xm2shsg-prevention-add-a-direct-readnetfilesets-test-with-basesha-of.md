---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/free-scope-io.mjs", "we:scripts/operations/__tests__/free-scope-io.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a direct readNetFileSets test with baseSha of 'bad', null and '' that asserts every row has b… (from web-everything/web-everything#7738 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/free-scope-io.mjs:103` — Add a direct readNetFileSets test with baseSha of 'bad', null and '' that asserts every row has baseUnavailable and that git is never called. A mutation-coverage gate on the guard would also catch it.
2. `we:scripts/operations/free-scope-io.mjs:66` — Add a ghExec test with a fake WE_FREE_SCOPE_GH_BIN that emits more than 1MB of output and asserts it is read in full. Alternatively, spy on the options passed.
3. `we:scripts/operations/free-scope-io.mjs:119` — Fetch the base separately from the heads, or retry the base alone after a failed combined fetch. Add a test with an unadvertised pull ref plus a missing base.
4. `we:scripts/operations/free-scope-io.mjs:101` — Add a unit test that calls readNetFileSets directly with baseSha 'origin/main' and with a non-string, and asserts every row comes back { ok:false, baseUnavailable:true } with no git calls. More generally, a review lens: every refusal branch in an exported function needs a direct-call test, not only one through its caller.
5. `we:scripts/operations/free-scope-io.mjs:172` — Add an \x1b[31m sequence to one it.each base-error case and assert the captured stderr contains no \x1b. Better: a shared sanitizeForTerminal helper with its own test, plus a check:standards rule flagging process.stderr.write of interpolated error text that does not go through it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7738@0fa8afbfb1e6e9971ea1efa8ea7689f110551b11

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
