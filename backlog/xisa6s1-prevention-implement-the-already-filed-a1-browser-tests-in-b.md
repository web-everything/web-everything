---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/interaction/fixtures/change-in-place.mjs", "we:backlog/8775-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md", "we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:tests/interaction/fixtures/__tests__/change-in-place.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Implement the already-filed A1 browser tests in backlog/8775: assert a new document after cancell… (from web-everything/web-everything#8084 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:tests/interaction/fixtures/change-in-place.mjs:55` — Implement the already-filed A1 browser tests in backlog/8775: assert a new document after cancellation and the same document after supersession, in Chromium and WebKit, and run them in CI.
2. `we:tests/interaction/fixtures/change-in-place.mjs:31` — Implement the already-filed A8 browser test, holding replacement loaders pending across two account changes and asserting exactly one draft save with the original account and original content; run it in CI.
3. `we:backlog/8775-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:19` — A check:standards rule for backlog cards: an Executable acceptance item that names a browser engine must match a project in we:playwright.config.ts, or the card's scope must include that file.
4. `we:src/_includes/block-descriptions/router-example/route-view.mjs` — Add the planned browser regression to the required gate, asserting one component mount and exactly one route-change for a destination with neither guard nor loader.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 4 → #6023.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8084@cd9e44632ee5411dba5d3c81995edb57bb075649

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
