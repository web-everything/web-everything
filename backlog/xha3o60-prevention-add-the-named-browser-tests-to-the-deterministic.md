---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the named browser tests to the deterministic test gate, asserting navigation metadata and inv… (from web-everything/web-everything#8177 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:653` — Add the named browser tests to the deterministic test gate, asserting navigation metadata and invocation counts; verify targeted mutations of recovery metadata and suppression conditions make them fail.
2. `we:src/_includes/block-descriptions/router-example/route-view.mjs:170` — Extend the 'a step ends the visit under way and comes to nothing' test table with a cancelled POST form and a cancelled cross-origin link, so each early return of #onNavigate has a row. Alternatively, narrow the rule's text.
3. `we:src/_includes/block-descriptions/router-example/route-view.mjs:264` — Add a test: take the view out, put it back, let it draw, mark the page, cancel a step, and expect the marked page to remain. As a class guard, a review-time mutation run over changed state-flag assignments would catch this.
4. `we:src/_includes/block-descriptions/router.njk:653` — Add a test that cancels more than `limit` steps with a later listener during one visit and asserts that the guard was asked at most limit + 1 times.
5. `we:src/_includes/block-descriptions/router-example/route-view.mjs:248` — Add a test where a newer navigation starts in the same step as the cancelled one and the ended visit would visibly run twice or draw. If no such case exists, drop the check.
6. `we:src/_includes/block-descriptions/router.njk:653` — Add named browser tests to the existing suite that assert the recovered navigation kind, unchanged guard-call count after failure, and only the newer destination being drawn; run them as a deterministic CI gate.
7. `we:tests/interaction/router-example.spec.ts:1184` — Add a deterministic parameterized browser test covering push, replace, reload, and traverse for both recovery triggers, asserting the navigationType received by the restarted guard or loader.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8177@2d4bac1974be4a71feef88049eb2e6b34cb59760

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
