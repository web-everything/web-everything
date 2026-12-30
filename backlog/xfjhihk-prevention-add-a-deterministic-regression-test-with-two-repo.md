---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/ratchet/views.ts", "we:src/plateau/types/depends/sheets/details.ts", "we:src/graduation/graduation-view.ts", "we:src/plateau/types/ratchet/__tests__/views.test.mjs", "we:src/plateau/types/depends/sheets/__tests__/details.test.mjs", "we:src/graduation/__tests__/graduation-view.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic regression test with two repositories sharing a rule, select one, follow its bar link… (from plateauapp/plateau-app#388 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/ratchet/views.ts:126` — Add a deterministic regression test with two repositories sharing a rule, select one, follow its bar link, and assert the opened repository set and total.
2. `we:src/plateau/types/depends/sheets/details.ts:168` — Add a deterministic test for a job running an isolated file, resolve every generated runs-list reference, and require non-null details for the correct file.
3. `we:src/graduation/graduation-view.ts:227` — Extend we:scripts/old-wip-gone.test.mjs with a source scan that fails when any non-test file under src/ names `wip:publish`. That one deterministic check covers every page.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#388@80c087a700a11e3b8ff56b3701a48efad867a27f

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
