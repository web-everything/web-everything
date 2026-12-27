---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-trend.vectors.ts", "we:src/_includes/block-descriptions/record-trend.njk", "we:conformance-vectors/__tests__/record-treemap.fixture.ts", "we:conformance-vectors/record-treemap.vectors.ts", "we:src/_includes/block-descriptions/record-treemap.njk", "we:conformance-vectors/record-trend-harness-contract.md", "we:conformance-vectors/__tests__/record-trend.vectors.test.mjs", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add horizontal-position assertions to the existing gap vector and register a faulty sample that c… (from web-everything/web-everything#8150 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-trend.vectors.ts:89` — Add horizontal-position assertions to the existing gap vector and register a faulty sample that compacts missing positions; enforce it through the deterministic faulty-sample tests.
2. `we:conformance-vectors/record-trend.vectors.ts:73` — Pair each negative zero assertion with an observable assertion that the numeric text exists and represents the supplied value; register an omission fault in both deterministic suites.
3. `we:src/_includes/block-descriptions/record-trend.njk:27` — Introduce a machine-checked guarantee-to-case inventory requiring named observable assertions, including sizing, placement, axes, and events, and corresponding faulty samples.
4. `we:conformance-vectors/__tests__/record-treemap.fixture.ts:327` — Catch URL parse failures and return the refused result; add a deterministic malformed-address vector asserting that unrelated records remain observable.
5. `we:conformance-vectors/record-trend.vectors.ts:118` — Add a case with a hidden reading beyond `max`/`min` (trend) and `domain-max` (series) that asks `sameWhateverHidden` or the count keys, plus a faulty sample "counts a hidden reading beyond an end". Durable gate: a suite check that every key reporting a count or number derived from values is asked in at least one case that has a hidden entry.
6. `we:conformance-vectors/record-treemap.vectors.ts:315` — Add a record object and an address object with a `javascript:` href to `links/a-password-or-another-scheme-is-refused`, with a faulty sample "trusts the address of a record object". Durable gate: one shared table of unsafe link inputs (each form times each bad address) that every suite with link inputs must run.
7. `we:conformance-vectors/record-treemap.vectors.ts:322` — State in RV-7 what holds when `origin` and `href` disagree (show the parsed origin, or refuse), and add one mismatch case with a faulty sample "shows the origin that the object claims".
8. `we:conformance-vectors/record-trend.vectors.ts:88` — Use { hidden: true } in one of the trend cases and one of the tree map cases, with a faulty sample "knows only one way to say hidden". Durable gate: a check that each suite that names RV-1 has at least one vector with each hidden form.
9. `we:src/_includes/block-descriptions/record-treemap.njk:31` — Say in RM-8 whether the part or the page owes the refusal words with `table-hidden`, and add one case with a refused link and `table-hidden` that pins the answer.
10. `we:conformance-vectors/record-treemap.vectors.ts:365` — Add a second hidden record with link `false` to `links/the-link-of-a-hidden-record-is-given-nowhere` and ask `rowRefused: []`, with a matching faulty sample.
11. `we:src/_includes/block-descriptions/record-trend.njk:23` — Add an explicit-number vector and faulty sample, and gate documented default/explicit equivalence on cases exercising both forms.
12. `we:src/_includes/block-descriptions/record-trend.njk:28` — Add dimension and stroke-thickness observations with named vectors and faulty samples; gate each normative sizing guarantee on an executable coverage mapping.
13. `we:src/_includes/block-descriptions/record-trend.njk:12` — Add an event observation and emitting faulty sample, and require a named coverage mapping for component event guarantees.
14. `we:conformance-vectors/record-trend.vectors.ts:78` — Add a deterministic coverage gate requiring named cases for both omitted defaults and every documented explicit format value.
15. `we:conformance-vectors/record-trend-harness-contract.md:297` — Maintain a clause-level guarantee-to-test manifest and gate newly introduced guarantees on named cases with observable assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8150@ec60e84061ba7139bc66973fb617776891a5865d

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
