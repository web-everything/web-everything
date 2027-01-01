---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/contexts.vectors.ts", "we:conformance-vectors/__tests__/contexts.fixture.ts", "we:conformance-vectors/contexts-harness-contract.md", "we:src/_includes/plug-descriptions/customcontext.njk", "we:conformance-vectors/__tests__/contexts.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a case subscribing to a non-default member with a distinct value, plus a hardcoded-text fault… (from web-everything/web-everything#8317 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/contexts.vectors.ts:51` — Add a case subscribing to a non-default member with a distinct value, plus a hardcoded-text faulty sample checked by the suite's deterministic fault matrix.
2. `we:conformance-vectors/__tests__/contexts.fixture.ts:411` — A test in we:contexts.vectors.test.ts that runs the sample 'tells the data in a second message' with the data given by render, assign, set and attach, and nested, and expects dataTold: true each time.
3. `we:conformance-vectors/contexts.vectors.ts:483` — Add blob:, file: and filesystem: to the scheme table of these generated cases, with a faulty sample 'also allows a blob address'.
4. `we:conformance-vectors/contexts-harness-contract.md:54` — Give the model a permitted variant that calls at subscribing, and a test that this variant still passes all cases.
5. `we:src/_includes/plug-descriptions/customcontext.njk:149` — Word the sentence as the allow list ('only http, https, mailto, tel or no scheme'), and add a text check that the schemes named on this page equal those of the wire format.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8317@00d49beebfd0fb921dbf887604ce7d716630307b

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
