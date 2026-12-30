---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/__tests__/stepper.fixture.ts", "we:src/_data/blocks/input-family.json", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add named cases for the documented omissions and require a machine-readable guarantee-to-case map… (from web-everything/web-everything#8214 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/input-family.vectors.ts` — Add named cases for the documented omissions and require a machine-readable guarantee-to-case mapping; require the temporal step-base mutant to fail a temporal case with a non-midnight-aligned minimum.
2. `we:conformance-vectors/input-family-harness-contract.md` — Add the named boundary cases and deterministic faulty samples for ignored disabled changes, ignored moves, empty-array fallback and incorrect required validity; gate each promised behavior on its mapped sample failing.
3. `we:conformance-vectors/__tests__/stepper.fixture.ts:325` — Add a parameterized negative test for press, focus and type on hidden outer and inner steps, asserting rejection by the right model and no action by faulty models.
4. `we:conformance-vectors/input-family.vectors.ts:484` — A check in we:input-family.vectors.test.ts that lists every text-bearing input of each part (label, help, error, placeholder, option label by property, own option text, group name) and requires a case whose value contains markup for each; add the missing select cases and faulty samples with it.
5. `we:src/_data/blocks/input-family.json:7` — A check:standards rule that rejects a raw HTML tag in a block `summary`, or removing `| safe` in we:block-pages.njk so that the summary is escaped as in we:project-webblocks.njk:44.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8214@72fd90cc97a7a25dbcb82e1c8c099422542c8503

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
