---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pnpm-setup.test.mjs", "we:scripts/setup-pnpm.mjs", "we:scripts/__tests__/setup-pnpm.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Extend the named download-limit test with an observable cancel callback and assert it runs when the limit… (from plateauapp/plateau-app#412 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pnpm-setup.test.mjs:186` — Extend the named download-limit test with an observable cancel callback and assert it runs when the limit is exceeded.
2. `we:scripts/pnpm-setup.test.mjs:77` — A mutation gate over we:scripts/setup-pnpm.mjs in CI that requires each throw condition to have a test that fails when it is removed. The cheapest first step is two more rows in the 'refuses a first part with' table: an over-indented line, and a child under a key with a value.
3. `we:scripts/pnpm-setup.test.mjs:92` — The same mutation gate over we:scripts/setup-pnpm.mjs. The cheapest first step is a settings row with a trailing U+00A0, a lock row with a leading empty line, and a lock row whose separator ends in something other than a line feed.
4. `we:scripts/setup-pnpm.mjs:32` — Refuse a carriage return, U+0085, U+2028 and U+2029 next to `---` anywhere in the lock file, or run the sign check on the project part too, with a named test for a third part whose separator ends in a carriage return.
5. `we:scripts/pnpm-setup.test.mjs:192` — Add a cancel callback to the mock stream and assert that the oversized-download test invokes it; retain this assertion in the automated test suite.
6. `we:scripts/setup-pnpm.mjs:98` — Extend the existing named test in we:scripts/pnpm-setup.test.mjs with a recorded ReadableStream cancel callback and assert that cancellation occurs after the size limit is exceeded.
7. `we:scripts/setup-pnpm.mjs:49` — Add a refusal case that jumps two levels with even indents (e.g. `packages:\n      x: true`), and run a mutation-testing gate (e.g. Stryker on we:scripts/setup-pnpm.mjs) in check:standards so each rejection clause must turn a named test red.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#412@8e183c65c2ce391c8a211ba923395ee6f6133ac6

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
