---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/unknown-prefix-scan.mjs", "we:scripts/operations/__tests__/unknown-prefix-scan.test.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Pass the names via a temp JSON file or stdin, not argv. Add a regression test that builds a name… (from web-everything/web-everything#7897 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/unknown-prefix-scan.mjs:29` — Pass the names via a temp JSON file or stdin, not argv. Add a regression test that builds a name list over 128KB (for example 3000 long names) and asserts no loader-error. A lint rule against `JSON.stringify(<dynamic list>)` interpolated into spawn `-e` scripts would also catch this class.
2. `we:scripts/operations/unknown-prefix-scan.mjs:28` — Pass loader inputs through a file or stdin (`spawnSync(..., { input })`) instead of interpolating them into argv. Add a test that feeds about 5k basenames of ~70 characters, or a check:standards lint that flags `spawnSync(...'-e', \`...${JSON.stringify(<array>)}...\`)` patterns.
3. `we:scripts/operations/unknown-prefix-scan.mjs:63` — Add a `detail` field (the child's error/status/signal plus captured stderr) alongside the reason, and assert it in UPS13/UPS14. As a review lens: a fail-closed path must keep its cause.
4. `we:scripts/operations/__tests__/unknown-prefix-scan.test.mjs:160` — Each parity test should include at least one hard-coded expectation that differs from the base behaviour (as UPS2/UPS3 do). As a review lens: an oracle-only assertion whose expected value is empty is suspect.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7897@38081c26a02ce818293aa8b8f06fc6063f808234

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
