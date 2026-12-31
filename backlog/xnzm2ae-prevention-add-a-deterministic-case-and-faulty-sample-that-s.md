---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/radio-group.vectors.ts", "we:conformance-vectors/pagination-harness-contract.md", "we:src/_includes/block-descriptions/pagination.njk", "we:conformance-vectors/__tests__/radio-group.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic case and faulty sample that suppress feedback only for German, asserting that… (from web-everything/web-everything#8232 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/radio-group.vectors.ts:129` — Add a deterministic case and faulty sample that suppress feedback only for German, asserting that visible and accessible localized feedback remain nonempty.
2. `we:conformance-vectors/pagination-harness-contract.md:574` — Add the current-number activation case and a faulty sample that cancels only that link, enforced by the existing sample-to-case tests.
3. `we:src/_includes/block-descriptions/pagination.njk:35` — Execute the documented handler in a deterministic test using deferred requests resolved in reverse order, and include it in CI.
4. `we:conformance-vectors/radio-group.vectors.ts:183` — Add cases with markup in an own option's label, its data-help and its optgroup words, plus a faulty sample 'reads own options as markup'. As a deterministic gate, add a check:standards rule: a suite whose cases supply choices both as `own` and as `options` must have a markup-stays-words case for each source.
5. `we:conformance-vectors/radio-group.vectors.ts` — Add a positive localized-message assertion and require the existing missing-message fault to fail this named case through the fault-mapping gate.
6. `we:conformance-vectors/pagination-harness-contract.md` — Add the named activation vector and a cancellation fault, enforced by the existing exact fault-to-case mapping tests.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8232@797c0ba19e764c3db0a407fe249199d59593ca77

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
