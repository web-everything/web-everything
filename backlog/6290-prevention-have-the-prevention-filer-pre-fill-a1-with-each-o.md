---
bornAs: xpjqial
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/6281-prevention-a-check-standards-rule-that-any-conveyor-module-w.md"]
dateOpened: "2026-10-18"
tags: []
---

# Prevention — Have the prevention filer pre-fill A1 with each owed guard as a separate [A#] line. Alternatively… (from web-everything/web-everything#5576 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/6281-prevention-a-check-standards-rule-that-any-conveyor-module-w.md:24` — Have the prevention filer pre-fill A1 with each owed guard as a separate [A#] line. Alternatively, add a check:standards rule that rejects status:open prevention cards whose Acceptance still contains the 'TODO: a command that fails' placeholder at the time they are picked up.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 2 → #5473, finding 3 → #5615.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5576@9fee24235531fcfdce45f8845f33acbefe22d892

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

## Review 2026-12-24 — pre-filling remains unproven

This card stays open. A validator test that rejects acceptance placeholders does not demonstrate that the prevention filer generates a separate `[A#]` line for each owed guard, and is not resolution evidence for that behavior.

Before resolving the pre-filling work, add the planned case "pre-fills A1 with each required command" in we:scripts/__tests__/review-set-label.approval-prevention-filing.test.mjs. Exercise the filer with multiple owed guards and inspect the generated card: each guard's required command must appear in its own acceptance item, in order, with no acceptance placeholder. This is a planned test, not an observed implementation or passing result.

The requested deterministic resolution-evidence check is tracked on #6955, including the distinction between generation and rejection evidence.
