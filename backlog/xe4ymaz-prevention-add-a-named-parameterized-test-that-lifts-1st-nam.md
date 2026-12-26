---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/xj8s4q2-gate-jsx-converter-changes-with-scoped-mutation-checks.md", "we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a named parameterized test that lifts 1st.name, -1st, -1-2 and -.5.x and expects the source u… (from web-everything/web-everything#8071 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:278` — Add a named parameterized test that lifts `1st.name`, `-1st`, `-1-2` and `-.5.x` and expects the source unchanged with a `no-javascript-name` diagnostic. For the whole class, the scoped mutation gate described in backlog card xj8s4q2 would fail on this surviving mutant; the card is filed but the gate does not exist yet.
2. `we:backlog/xj8s4q2-gate-jsx-converter-changes-with-scoped-mutation-checks.md:17` — Add named planned gate tests with assertions on failure status and CI invocation, and require them when implementing the gate.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8071@3da2998d7aaa69571b95e012d631955cafddf003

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
