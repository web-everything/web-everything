---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/account-change.mjs", "we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs", "we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/account-change.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/ask-before-leaving.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic regression test that holds replacement pending, appends content, directly tri… (from web-everything/web-everything#8136 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/account-change.mjs:46` — Add a deterministic regression test that holds replacement pending, appends content, directly triggers another account change, and asserts saveDraft receives no additional calls.
2. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:12` — Add a deterministic regression test forwarding accepted navigation info to the same URL with a different navigation type, asserting a second prompt and no navigation until it is accepted.
3. `we:tests/interaction/router-example.spec.ts:1867` — In the shared `page` fixture's teardown, wait for or stop any pending navigation (for example, count held requests in prepare() and wait until they are answered), so no test can leak one. Also run this spec in CI with Playwright's failOnFlakyTests.
4. `we:src/_includes/block-descriptions/router-example/account-change.mjs:49` — Add a named test: accountChanged('ben') with the new document held, append content, throw NobodySignedIn with the current session, then accountChanged('cat'); expect one draft and no change of its own. Add the same for the /login step. For the class, a mutation check over the router-example modules in the interaction lane.
5. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:12` — Add a named test: Back from a page with askBeforeLeaving, answer yes once, expect one dialog and the earlier page. The same mutation check over the router-example modules would catch the class.
6. `we:src/_includes/block-descriptions/router-example/route-view.mjs:76` — Add one test that cancels an intercepted navigation before its handler runs and then moves the view, and one that starts a newer step shortly before the limit of the earlier one. A mutation check over these modules covers the class.
7. `we:tests/interaction/router-example.spec.ts` — Add a named test that explicitly changes account while replacement is pending and asserts that saveDraft is never called; verify that removing the save guard makes it fail.
8. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs` — Add a named same-address test that forwards approval to a different navigation type and asserts another prompt; verify that removing the type from step() makes it fail.
9. `we:tests/interaction/router-example.spec.ts` — Add a named test that triggers accountChanged after replacement begins and content is appended, asserting zero draft saves; require a targeted mutation removing empty()'s !leaving condition to fail that test.
10. `we:tests/interaction/router-example.spec.ts` — Add a named same-URL test that forwards agreed info from push to replace or reload and asserts another prompt; require a targeted mutation omitting navigationType from step() to fail it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8136@95f8a988ab5100204c0697de6e865dd6deb705f3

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
