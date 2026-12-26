---
kind: story
size: 3
status: open
scope: ["we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md", "we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs", "we:tests/interaction/fixtures/change-in-place.mjs", "we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/ask-before-leaving.test.mjs", "we:tests/interaction/fixtures/__tests__/change-in-place.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Require documentation acceptance items with mechanically checkable text requirements to name a st… (from web-everything/web-everything#8084 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8084's review (reviewed head `9164c96b1e7e3355753034a1a832b0c106ad1e35`) to prevention-outstanding by naming a guard neither captured nor filed:
1. `we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:17` — Require documentation acceptance items with mechanically checkable text requirements to name a static assertion in their test mapping.
2. `we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:18` — Gate acceptance completion on a named test mapping that identifies the event phase and asserts the termination bound, or verifies the selected documentation alternative.
3. `we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:19` — Require the A4 mapping to name the reload scenario and its visible-content assertion, including a static test if the documentation alternative is chosen.
4. `we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:20` — Require A5 to map to a parameterized regression test combining loader failure with both component actions and asserting exactly one error notification.
5. `we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:21` — Require the A6 test mapping to combine traversal, reconnection and failure, with an explicit scroll-position assertion.
6. `we:backlog/xaj0sir-router-example-tell-a-stopped-reload-from-an-overtaken-one-a.md:22` — Require the A7 test mapping to explicitly omit both attributes and assert draw and notification counts.
7. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:7` — Add a test in we:tests/interaction/router-example.spec.ts, under 'leave guards', where a nested route-view draws while the dialog is open and a late yes still counts. For the class: a mutation run over router-example/*.mjs that fails on a surviving condition.
8. `we:tests/interaction/fixtures/change-in-place.mjs:55` — Add a deterministic browser regression test distinguishing cancellation without a successor from supersession, asserting document replacement for the former; this work is already identified in backlog Acceptance A1.
9. `we:src/_includes/block-descriptions/router-example/route-view.mjs` — Add browser regression cases crossing loader failure with component navigation and removal, asserting exactly one error notification; this work is already identified in backlog Acceptance A5.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 9 → #5473, finding 10 → #5360, finding 13 → #5360.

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
