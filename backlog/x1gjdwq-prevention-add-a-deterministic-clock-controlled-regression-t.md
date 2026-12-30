---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/live-reports-rt-owed.test.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/README.md", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic clock-controlled regression test asserting no second request before the default hourl… (from plateauapp/plateau-app#389 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/live-reports-rt-owed.test.mjs` — Add a deterministic clock-controlled regression test asserting no second request before the default hourly boundary and a retry afterward; this guard needs a backlog filing.
2. `we:tools/live-adapters/send.mjs:1608` — Use the hourly pace only where NOT_KNOWN is the only reason something is owed, that is, where every other mark in `titled` is still allowed by `reportsNow()`. Add a named test to we:scripts/live-reports-rt-owed.test.mjs: count file lost, kind closed, word taken back, kind opened again, and the report is gone within the take-back pace.
3. `we:tools/live-adapters/README.md:249` — Add a small repository test that no script under scripts/ or tools/ other than the tests calls `we:clear-reports.mjs` with `take`. It could follow the file scan in we:scripts/old-wip-gone.test.mjs.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#389@ac6cc88cdab8946cc6eee314f07996d355c4d256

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
