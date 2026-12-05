---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/daemon-smoke-slots.mjs", "we:docs/agent/testing/smoke-slot-priority.md", "we:scripts/lib/__tests__/daemon-smoke-slots.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Write each invalid-item test as a mix of one valid and one invalid item (for example ['we:review-… (from web-everything/web-everything#7790 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/daemon-smoke-slots.mjs:51` — Write each invalid-item test as a mix of one valid and one invalid item (for example `['we:review-daemon.mjs', ' ']`) so only the validation branch can produce false. A mutation-testing lens on new guard predicates would flag this kind of surviving mutant.
2. `we:scripts/lib/daemon-smoke-slots.mjs:44` — Use a separate log message for the expected no-match outcome, and have a test assert that routine entries never log the 'inspect we:daemon-rebuild-settings.json' remediation text. A review lens that checks whether log severity and wording match the outcome would also catch this.
3. `we:scripts/lib/daemon-smoke-slots.mjs:51` — In the `entry priority fails to routine on bad input` test, pair each invalid configured item with a valid one, e.g. `['we:review-daemon.mjs', ' ']`, so each validity clause is tested in a list that would otherwise match. More generally, add a review-lens rule that every 'one invalid item disables the list' guard gets a mixed-list test.
4. `we:docs/agent/testing/smoke-slot-priority.md:8` — Add named boundary and retry tests to the smoke-slot suite and run them in the required test gate; link those tests from the guarantee documentation.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7790@ab400c38f8a48d5e069df92313af569ecdca4a8e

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
