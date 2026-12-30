---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/sectioned-nav-harness-contract.md", "we:conformance-vectors/sectioned-nav.vectors.ts", "we:src/_includes/block-descriptions/sectioned-nav.njk", "we:conformance-vectors/__tests__/sectioned-nav.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Extend the observation to distinguish open, closed and unspecified states, and add a faulty sampl… (from web-everything/web-everything#8224 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/sectioned-nav-harness-contract.md:70` — Extend the observation to distinguish open, closed and unspecified states, and add a faulty sample that omits only the closed announcement; require the existing sample-to-case gate to catch it.
2. `we:conformance-vectors/sectioned-nav.vectors.ts:40` — Add arrow-key steps and a faulty sample that moves focus on arrows, then enforce its detection through the existing sample-to-case gate.
3. `we:conformance-vectors/sectioned-nav.vectors.ts:140` — Keep one shared list of refused RV-6 addresses (plain, leading space, embedded tab, scheme-less with a user name) and generate the cases of every suite from it. Add a check:standards rule that a suite whose contract has an RV-6 line covers every address in that list or names the missing one under 'Not graded'.
4. `we:conformance-vectors/sectioned-nav-harness-contract.md:70` — Add an observation distinguishing closed from unspecified, plus a missing-closed-announcement fault enforced by the existing named-case and exact-key tests.
5. `we:conformance-vectors/sectioned-nav-harness-contract.md` — Add an observation distinguishing explicit closed state from missing state and a dedicated faulty sample; require the named closed-state case to reject that sample through the existing fault-matrix tests.
6. `we:src/_includes/block-descriptions/sectioned-nav.njk:9` — Extend the key vocabulary and add an arrow-navigation faulty sample whose rejection is enforced by the existing fault-matrix tests.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8224@6e297b8f5a5d34b1ed9a1aacbc9fab56e824ff77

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
