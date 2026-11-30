---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/settings/rebuild-smoke.json"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — A deterministic PR-open gate that refuses when the prep requires LIVE proof and the body lacks a… (from web-everything/web-everything#7685 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/settings/rebuild-smoke.json:7` — A deterministic PR-open gate that refuses when the prep requires LIVE proof and the body lacks a structured L1/L2 evidence block. This PR files it as backlog #8733; it is not implemented yet.
2. `we:scripts/settings/rebuild-smoke.json:7` — Require each post-merge acceptance line to be filed as its own follow-up backlog item that can only resolve with recorded before/after numbers. Card #8733 mentions a separately recorded follow-up, but no such item for this change is in the diff, so it still needs filing.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 3 → #5360, finding 4 → #5360, finding 5 → #5360, finding 6 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7685@8feab933973db540e6f99780afe79c626250ea07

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
