---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/relative-time.vectors.ts", "we:conformance-vectors/__tests__/relative-time.vectors.test.ts", "we:conformance-vectors/__tests__/relative-time.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic a-property-set-reflects-the-attribute case in we:web-everything/conformance-v… (from web-everything/web-everything#8225 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/relative-time.vectors.ts:388` — Add a deterministic `a-property-set-reflects-the-attribute` case in we:web-everything/conformance-vectors/__tests__/relative-time.vectors.test.ts, backed by driver observations of actual attributes after string assignments and boolean enable/disable operations; include a fault that preserves rendering while suppressing reflection.
2. `we:conformance-vectors/relative-time.vectors.ts:241` — Add a case with `full`, an unknown zone and a reader's zone other than UTC, asserting `seen`, plus a faulty sample `takes UTC for an unknown zone in the full time`. For the class: a check that each setting-fallback rule has a case for every key that setting feeds (`seen` and `tip` for `zone`).
3. `we:conformance-vectors/relative-time.vectors.ts:279` — Add `past` cases at 60 s (not told) and 61 s (told), with a faulty sample that uses a wider limit. For the class: a suite gate that requires each numeric limit in a rule to have a case on both sides within one step.
4. `we:conformance-vectors/relative-time.vectors.ts:109` — Add `2026-06-15T25:00:00Z` and `2026-06-15T11:61:00Z` to the `wrong` list, with a faulty sample `takes an hour that does not exist`. For the class: one shared list of invalid moments, used by every suite that reads a date and time.
5. `we:conformance-vectors/__tests__/relative-time.vectors.test.ts:95` — Gate that every fault fails its named witness and every correct-model case passes; generate any exhaustive failure matrix from those executions instead of maintaining it manually.
6. `we:conformance-vectors/relative-time.vectors.ts:387` — Add attribute observations after property assignments and a deterministic faulty sample that preserves rendering and property values while suppressing attribute writes; require the named case to reject it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8225@aedf04fa0ed74c6cb89ede368897d6cbe4dc49cf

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
