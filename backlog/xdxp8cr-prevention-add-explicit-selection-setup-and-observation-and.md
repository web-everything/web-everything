---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/contexts-harness-contract.md", "we:src/_includes/plug-descriptions/customcontext.njk", "we:conformance-vectors/contexts.vectors.ts", "we:conformance-vectors/__tests__/contexts.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add explicit selection setup and observation, and a deterministic test requiring the named case t… (from web-everything/web-everything#8307 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/contexts-harness-contract.md:460` — Add explicit selection setup and observation, and a deterministic test requiring the named case to reject a selection-clearing faulty sample; this guard still needs a backlog filing.
2. `we:src/_includes/plug-descriptions/customcontext.njk:130` — Represent subscription mode explicitly and add a deterministic coverage gate requiring notification, stopping, and movement cases with discriminating faulty samples for both modes; this guard still needs a backlog filing.
3. `we:src/_includes/plug-descriptions/customcontext.njk:139` — Add a synchronous observation case and a deterministic test requiring it to reject a delayed-set-notification faulty sample; this guard still needs a backlog filing.
4. `we:conformance-vectors/contexts.vectors.ts` — Add a request after completion and a deterministic test requiring the named case to reject a faulty sample that discards completed-load state; this guard still needs a backlog filing.
5. `we:conformance-vectors/contexts.vectors.ts:389` — A test in we:contexts.vectors.test.ts that requires each scheme the model refuses to occur in at least one published CX-8 case, plus a faulty sample 'refuses only javascript' with its line in the contract. The existing test 'every faulty sample has a line, and every line a faulty sample' then keeps it in place.
6. `we:conformance-vectors/contexts.vectors.ts:126` — One shared list of disguised script addresses for every suite with an `href` case, including one with two leading characters from U+0000 to U+0020, and a check:standards rule that such suites use it. Extend the test 'CX-8 repeats each address control character in ...' to require two leading characters.
7. `we:conformance-vectors/contexts.vectors.ts:422` — A test in we:contexts.vectors.test.ts that computes from the CX-8 cases a grid of place (plain, row, condition) by moment (render, update, added later) for text and for href, and fails on an empty cell.
8. `we:conformance-vectors/contexts.vectors.ts:402` — Let the same CX-8 grid test also list the steps set, attach and move as moments.
9. `we:conformance-vectors/contexts-harness-contract.md:78` — Define `holdsNoData` over every console message of the case, and add a faulty sample that logs the value in a separate message. The existing test 'every faulty sample has a line, and every line a faulty sample' then keeps it in place.
10. `we:src/_includes/plug-descriptions/customcontext.njk:130` — Put such promises inside a numbered rule, so that we:rule-rows.test.ts asks for a row, or list them in the contract's column of what is not graded.
11. `we:src/_includes/plug-descriptions/customcontext.njk:143` — A check:standards rule that the words 'address rules' on a page must be a link to the section that defines them.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8307@76843334cb606f7ae895cf4108452cda22155b67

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
