---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/status-line.njk", "we:conformance-vectors/data-state.vectors.ts", "we:src/_includes/block-descriptions/data-state.njk", "we:conformance-vectors/data-state-harness-contract.md", "we:conformance-vectors/__tests__/data-state.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Run the executable documentation example against a fake EventSource in a deterministic test cover… (from web-everything/web-everything#8251 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/status-line.njk:79` — Run the executable documentation example against a fake EventSource in a deterministic test covering open, loss, recovery, and messages without state changes.
2. `we:conformance-vectors/data-state.vectors.ts:688` — Add a deterministic queued-task control and fault samples that omit the dispatch-time freshness and attachment checks; require the corresponding named cases to reject them.
3. `we:src/_includes/block-descriptions/data-state.njk:87` — Add language observations and an unsupported-language vector, with fault samples for missing fallback marking and marking the page’s words incorrectly.
4. `we:conformance-vectors/data-state.vectors.ts:735` — Add a case such as `what-is-text-in-the-short-form` (what: '<b>logs</b> read', short: true; observe seen, told, described, noElement) with a faulty sample 'reads what as markup in the short form'. As a gate for the class: a suite check that every attribute documented as page text has a markup case in each form in which it is shown.
5. `we:src/_includes/block-descriptions/data-state.njk:92` — Add a render option in which the listener refreshes or removes another late line at the first `data-late`, with a case for each and a faulty sample 'does not look again when the event is sent'; until then, name both halves in the Not graded column of DS-7. As a gate for the class: a review check that each new rule sentence maps to a case or to a Not graded entry.
6. `we:src/_includes/block-descriptions/data-state.njk:87` — Add a language-marking observation and the named vector, with a deterministic test requiring incorrect component and page-word language assignments to fail.
7. `we:src/_includes/block-descriptions/data-state.njk:93` — Add deterministic queued-delivery cases and fault variants that independently omit the freshness and connection checks, and require each variant to fail its named case.
8. `we:conformance-vectors/data-state-harness-contract.md:1833` — Add a language observation key and a deterministic unsupported-language case, with fault variants for missing component language and incorrectly relabeled page text.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8251@e7a87b3076723a346e5897c17e890c31a260e987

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
