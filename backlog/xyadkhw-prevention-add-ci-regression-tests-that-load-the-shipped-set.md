---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/settings/merge-queue.json", "we:scripts/lib/enqueue-on-event.mjs", "we:scripts/lib/__tests__/enqueue-on-event.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add CI regression tests that load the shipped setting, assert suppression before and eligibility… (from web-everything/web-everything#8248 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/settings/merge-queue.json:15` — Add CI regression tests that load the shipped setting, assert suppression before and eligibility at the configured expiry boundary, and verify that existing pass holds still apply.
2. `we:scripts/settings/merge-queue.json:15` — In we:scripts/lib/__tests__/settings-files.test.mjs, next to the cleanFirst/snapshotFirst case, assert that the shipped catchUp.pendingExpiryMinutes resolves to 2 with source 'tool'. For the class: a check:standards rule that every non-default leaf in scripts/settings has a named test.
3. `we:scripts/lib/enqueue-on-event.mjs:1151` — Change that handle-level test, or add one, to configure 2 minutes, advance the clock 3 minutes and assert the 'expired pending' retry. For the class: a review rule or lint that setting pass-through tests use a non-default value.
4. `we:scripts/settings/merge-queue.json:15` — Add a deterministic PR validation gate requiring each behavioral guarantee to reference a test path, named case, and observable assertion; test explicit configuration separately from fallback defaults.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8248@088aae34f85cc1e544264718ba014a45e2c5027f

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
