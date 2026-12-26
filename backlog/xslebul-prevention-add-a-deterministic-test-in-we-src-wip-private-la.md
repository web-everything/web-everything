---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/diagnostics/capture.ts", "we:src/wip/glance/glance-requests-view.ts", "we:src/wip/private-labels.test.ts", "we:src/diagnostics/__tests__/capture.test.mjs", "we:src/wip/glance/__tests__/glance-requests-view.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic test in we:src/wip/private-labels.test.ts with a private class sentinel and sibling e… (from plateauapp/plateau-app#349 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/diagnostics/capture.ts:38` — Add a deterministic test in we:src/wip/private-labels.test.ts with a private class sentinel and sibling elements; assert that the captured selector omits the sentinel and preserves the expected positional selector.
2. `we:src/diagnostics/capture.ts:128` — Add a table test in we:diagnostics.test.ts that sends one marked query value through every address site (route, fetch, XHR, WebSocket, error source, submit) and searches the whole buffer. Add a check:standards rule that we:src/diagnostics/capture.ts calls scrubUrl only inside `address`.
3. `we:src/wip/glance/glance-requests-view.ts:163` — Add `renderThread(undefined)` to the by-rule check that every element without `data-fixed` is labelled "private text", as the loading page already has.
4. `we:src/diagnostics/capture.ts:51` — Add one assertion to the editable-region test: an element around a contenteditable="false" child keeps its label.
5. `we:src/diagnostics/capture.ts:93` — Add a rule in we:scrub.ts scrubText that empties query values of any URL found in free text. Pin it with a test that puts a marked query value in a stack, a console argument and a fetch error message.
6. `we:src/diagnostics/capture.ts:38` — Add a deterministic regression test using a class-only private element with a unique sentinel and assert that the logged selector excludes it.
7. `we:src/wip/private-labels.test.ts:158` — Add a deterministic parameterized test in we:plateauapp/plateau-app/src/wip/private-labels.test.ts covering private ids and classes independently.
8. `we:src/diagnostics/capture.ts:64` — Add a deterministic channel-matrix test in we:plateauapp/plateau-app/src/diagnostics/diagnostics.test.ts using ordinary query parameters and asserting both retained names and absent values.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#349@e025a6e12d42e8d42ceef33a58106a93d07e5c2f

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
