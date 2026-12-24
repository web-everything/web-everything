---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel-harness-contract.md", "we:backlog/x9dp4nl-detail-panel-the-conformance-cases-still-to-come.md", "we:conformance-vectors/detail-panel.vectors.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Have the x410529 inventory check in check:standards require one entry per untrusted input source… (from web-everything/web-everything#7965 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:conformance-vectors/detail-panel-harness-contract.md:15` — Have the x410529 inventory check in check:standards require one entry per untrusted input source (address, loader answer, error) and fail when a source has no case. Add `address/hostile-or-malformed-id` to group 3 of x9dp4nl.
2. `we:backlog/x9dp4nl-detail-panel-the-conformance-cases-still-to-come.md:38` — Have the x410529 inventory check list RV-6 to RV-8 clause by clause and reject any clause with no case. Add `links/no-fetch-or-preview` to group 7, observing that no request goes to the address before activation.
3. `we:conformance-vectors/detail-panel.vectors.ts:130` — Build the proof check that x410529 files: a case counts as proven only with a passing candidate run and a failing faulty sample tied to the same source revision, so an edited expectation loses its proven state. This change files that card but does not build the gate.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 3 → #5590.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7965@84edcd29f26375532c1d9b9f548467cc9ea31c51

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
