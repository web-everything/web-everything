---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-list.fixture.ts", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a faulty sample such as 'names a group by its hidden heading', with contract lines for the th… (from web-everything/web-everything#8344 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-list.fixture.ts:600` — Add a faulty sample such as 'names a group by its hidden heading', with contract lines for the three hidden-heading cases, and compute `groupNamedAsHeading` and `nowhere` from the modelled `groupName`. The existing test 'breaks exactly its keys in' then guards it. File this as a card.
2. `we:conformance-vectors/record-list.vectors.ts:956` — Ask for a reading between the two `set-list` steps, for example a `saysHiddenBefore` key, or add a `hidden: true` twin of `a-group-heading-hidden-later-goes-at-once`. As a gate, add a suite test that every `set-list` step that hides an entry has at least one key read after it and before the next step. File this as a card.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8344@801be2c64bff3eb13f3a3ca5c8e017c36cfd1319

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
