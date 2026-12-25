---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/xqr2gv7-a-tracked-test-file-that-no-suite-runs-fails-the-build.md"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Provide the named scenario matrix for A3 and enforce the acceptance-to-test mapping with a determ… (from web-everything/web-everything#7975 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/xqr2gv7-a-tracked-test-file-that-no-suite-runs-fails-the-build.md:23` — Provide the named scenario matrix for A3 and enforce the acceptance-to-test mapping with a deterministic card check.
2. `we:backlog/xqr2gv7-a-tracked-test-file-that-no-suite-runs-fails-the-build.md:24` — Add named caller-level fixture tests for A4 and enforce their explicit mapping with a deterministic card check.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 6 → #5473, finding 2 → #5625, finding 5 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7975@15a7145285f887ec5d5b0a3b73c27505f8b330d2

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
