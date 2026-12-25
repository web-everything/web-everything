---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts", "we:conformance-vectors/detail-panel.vectors.ts", "we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named keep/discard cases in we:conformance-vectors/detail-panel.vectors.ts and caller-spe… (from web-everything/web-everything#7997 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:397` — Add the named keep/discard cases in we:conformance-vectors/detail-panel.vectors.ts and caller-specific guard-bypass samples; require we:conformance-vectors/__tests__/detail-panel.vectors.test.ts to verify that each sample fails its mapped preservation assertions.
2. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:393` — Add cases such as `unsaved/navigation-outcomes/close-call-keep` and `open-call-keep` (typed text, then the call; expect `asking`, `noteText`, `shown`) with a faulty sample 'a call by the page does not ask'. As a gate for the class, use the obligation-to-case mapping planned in card 8758, extended to fail when a rule clause listed as 'not graded' has no open backlog entry.
3. `we:conformance-vectors/detail-panel.vectors.ts:400` — Give the `throw` and `reject` answers a fixed message in the contract, add `noText` for it to both cases, and add a faulty sample 'the message of a thrown error is shown'. The existing test 'every key of every case is broken by a line of its own' then enforces the sample.
4. `we:backlog/8759-detail-panel-the-conformance-cases-still-to-come.md:35` — Amend A2 to accept a recorded reader check for group 9. As a gate, have the mapping check planned in card 8758 compare the case names in a card's Acceptance with the suite and require an explicit exemption for each missing name.
5. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:398` — Add the named unsaved-call cases and a deterministic coverage gate requiring open and close cases for both keep and discard outcomes.
6. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:398` — Add the named cases and separate faulty samples that bypass each API guard; require the existing sample-to-case check to detect both bypasses. This guard still needs to be filed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7997@d192ef8a8e867d8c9cd7ea31dc8f8730d6f9acff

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
