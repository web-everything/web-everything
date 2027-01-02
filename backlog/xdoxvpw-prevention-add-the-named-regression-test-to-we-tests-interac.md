---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the named regression test to we:tests/interaction/router-example.spec.ts: recover a retained… (from web-everything/web-everything#8360 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/route-view.mjs:146` — Add the named regression test to we:tests/interaction/router-example.spec.ts: recover a retained page, remove the view, allow cleanup, change the address, reinsert it, and assert the rendered page and route-change identify the current address.
2. `we:src/_includes/block-descriptions/router-example/route-view.mjs:101` — Add cases to we:tests/interaction/router-example.spec.ts in which the kept page also has route:guard="asked", and the guard answers no, redirects, or waits after the leave guard's no. Assert t.asked and that the page is not shown. More general: a review rule that every new way into #load or #visit gets a case with a refusing guard.
3. `we:src/_includes/block-descriptions/router-example/route-view.mjs:146` — Add a named test: a kept page whose guard is pending, the view removed, put back after a task, and the page of location.href drawn. A mutation run over the changed lines of we:src/_includes/block-descriptions/router-example/route-view.mjs would find this class by script.
4. `we:src/_includes/block-descriptions/router-example/route-view.mjs:113` — Add a named test with a pending guard or loader on the kept page, a cancelled step during the wait, and an assertion on the page drawn and on route.state. The same mutation run over changed lines would find it by script.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8360@28decf9c7fcc75ba0bbde6cf5eaf98a98694120d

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
