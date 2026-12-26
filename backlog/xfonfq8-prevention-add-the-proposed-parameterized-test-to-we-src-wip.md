---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/wip/glance/glance-mount.ts", "we:src/plateau/data/live.ts", "we:src/wip/glance/glance-requests-view.ts", "we:live-hosted.js", "we:wrangler.toml", "we:scripts/worker-gate.test.mjs", "we:src/wip/glance/__tests__/glance-mount.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs", "we:src/wip/glance/__tests__/glance-requests-view.test.mjs", "we:./__tests__/live-hosted.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add the proposed parameterized test to we:src/wip/signed-out-next.test.ts and the regular test gate: deli… (from plateauapp/plateau-app#357 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/wip/glance/glance-mount.ts:281` — Add the proposed parameterized test to we:src/wip/signed-out-next.test.ts and the regular test gate: deliver while signed out, accept sign-in, assert a fresh request, then assert its returned list is stored. This guard remains to be filed.
2. `we:src/plateau/data/live.ts:231` — Add a named test to the 'a kept page left while it was loading itself for new data' block that answers the back step with a list lacking the drawn kind and expects the figures to be gone. In this branch, treat a yes that lacks a kind in `had` or `drawn` as `gone()`.
3. `we:src/wip/glance/glance-requests-view.ts:305` — Have the test record every `setItem` on 'plateau:wip-requests' and assert that none ever held '4711'. A mutation check on changed guard lines (`if (!endNoted())`) would catch the whole class.
4. `we:src/plateau/data/live.ts:227` — Add kept-page tests in we:signed-out-next.test.ts for a refusal and for a yes that arrive after a sign-out and new sign-in, asserting that `endNoted()` stays false after the refusal. Add one test where reading `localStorage` itself throws and the sign-in still counts.
5. `we:live-hosted.js:234` — Add the form `{ ...day, 'x-record': 'line', day: '2027-03-07' }`, cut down to day fields, to the refused forms in 'is taken by the site as days and nothing else, whatever a record calls itself'.
6. `we:wrangler.toml:67` — Add a deterministic UI test with usage enabled and no delivery, asserting menu and Now omission and the exact /usage empty state.
7. `we:scripts/worker-gate.test.mjs:384` — Add a deterministic deployment-configuration test asserting that LIVE_SESSION_LINES is absent or disabled wherever usage is enabled.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#357@e63b476888f5622390c907216d41c3cfb7a99bcb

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
