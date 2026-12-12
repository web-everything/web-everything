---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/red-team-dispatch-queue.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — A PR-body check that each live or manual Acceptance item named by the prep has a recorded result… (from web-everything/web-everything#7825 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/red-team-dispatch-queue.test.mjs` — A PR-body check that each live or manual Acceptance item named by the prep has a recorded result or an explicit 'pending' line.
2. `we:scripts/lib/__tests__/red-team-dispatch-queue.test.mjs:2210` — Make replay readers delegate to a fallback that throws, or that records into the asserted spy, so the assertion has a path to fail. More generally, a review lens or a mutation probe in delivery-loop review: break the guarded path and confirm the named test reddens; a vacuous `not.toHaveBeenCalled` survives that probe.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7825@4da569ec805c72d7eaf5e37ef6c6c695622f9213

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
