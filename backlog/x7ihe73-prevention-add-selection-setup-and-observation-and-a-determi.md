---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/contexts-harness-contract.md", "we:src/_includes/plug-descriptions/customcontext.njk", "we:conformance-vectors/contexts.vectors.ts", "we:conformance-vectors/__tests__/contexts.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add selection setup and observation, and a deterministic test requiring the named selection case… (from web-everything/web-everything#8307 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/contexts-harness-contract.md:447` — Add selection setup and observation, and a deterministic test requiring the named selection case to reject a selection-clearing faulty sample.
2. `we:src/_includes/plug-descriptions/customcontext.njk:130` — Represent subscription mode explicitly and gate coverage on named notification, stopping, and movement cases with discriminating faulty samples for both modes.
3. `we:src/_includes/plug-descriptions/customcontext.njk:139` — Add a no-wait set case and a deterministic test requiring it to reject a delayed-set-notification faulty sample.
4. `we:conformance-vectors/contexts.vectors.ts` — Add a request after completion and a deterministic test requiring the named case to reject a faulty sample that discards completed-load state.
5. `we:conformance-vectors/contexts.vectors.ts:126` — One shared list of disguised script addresses for every suite with an `href` case, with a test that each of tab, line feed and carriage return stands at least twice in one entry, enforced by a check:standards rule.
6. `we:conformance-vectors/contexts.vectors.ts:421` — A test in we:contexts.vectors.test.ts that computes from the CX-8 cases a grid of place (plain, row, condition) by moment (render, update, added later) for text and for href, and fails on an empty cell.
7. `we:conformance-vectors/contexts.vectors.ts:369` — Let the same place-by-moment grid test for CX-8 also list the steps set, attach and move.
8. `we:conformance-vectors/contexts-harness-contract.md:110` — Define `holdsNoData` over every console message of the case, and add a faulty sample that logs the value in a separate message.
9. `we:src/_includes/plug-descriptions/customcontext.njk:133` — Put such promises inside a numbered rule, so that we:rule-rows.test.ts asks for a row, or list them in the 'Not graded' column.
10. `we:src/_includes/plug-descriptions/customcontext.njk:143` — A check:standards rule that the words 'address rules' on a page must be a link to the section that defines them.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8307@3b97ebe199306ff511f4028e3a75a28193fc330a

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
