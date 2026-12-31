---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-range.vectors.ts", "we:conformance-vectors/color-key.vectors.ts", "we:conformance-vectors/record-range-harness-contract.md", "we:conformance-vectors/__tests__/color-key.vectors.test.ts", "we:src/_data/blocks/record-range.json", "we:src/_includes/block-descriptions/color-key.njk", "we:conformance-vectors/__tests__/record-range.vectors.test.mjs", "we:conformance-vectors/__tests__/color-key.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add deterministic conformance cases accepting both permitted ordinary-time formats while requirin… (from web-everything/web-everything#8246 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-range.vectors.ts` — Add deterministic conformance cases accepting both permitted ordinary-time formats while requiring offsets for repeated hours.
2. `we:conformance-vectors/color-key.vectors.ts` — Add table-driven vectors with conflicting values in every explicitly ignored field and require corresponding faulty samples to fail.
3. `we:conformance-vectors/record-range.vectors.ts` — Add an omitted-attribute vector and a faulty sample that removes the default wording, enforced by the existing sample-to-case tests.
4. `we:conformance-vectors/record-range.vectors.ts` — Add a non-UTC omitted-zone vector and a faulty sample that defaults only absent zones to UTC.
5. `we:conformance-vectors/color-key.vectors.ts:358` — Add a colour-key case with a real label text under both hidden spellings, with that text and its address in `nowhere`, plus a sample 'shows a hidden label'. As a general gate, a check that every suite taking labelAbsences or absences has at least one case where a hidden entry sits over a non-null value for each such list.
6. `we:conformance-vectors/record-range.vectors.ts:448` — Add cases that hide the low alone and the middle alone and observe `rows`, `drawn`, `scaleKept` and `nowhere`, and add '500' and '900' to `nowhere` in the value-by-value case. A deterministic gate could require that any case with a hidden entry over a non-null value lists that value in `nowhere`.
7. `we:conformance-vectors/color-key.vectors.ts:392` — Share one table of refused and misleading addresses across all suites whose part takes `links`, and gate it with a check that every such suite uses the table or names the gap under 'Not graded'.
8. `we:conformance-vectors/record-range-harness-contract.md:627` — Add one refused and one resolved link object plus `noHandle` to record-range, or list them under 'Not graded'. A check could require each shared RV rule cited by a suite's contract to have either a case or a 'Not graded' line.
9. `we:conformance-vectors/__tests__/color-key.vectors.test.ts:49` — Use a shared test helper that verifies designated case/key witnesses for each fault, coverage of every observation, and passing reference cases, without requiring faults to pass all other cases; require new suites to use that helper.
10. `we:src/_data/blocks/record-range.json:25` — Add a deterministic default-versus-explicit input test matrix for documented fallback attributes, including an empty range without `empty`.
11. `we:src/_data/blocks/record-range.json:15` — Gate timezone behavior with parameterized cases for absent, valid, and invalid zone inputs against a non-UTC reader zone.
12. `we:src/_includes/block-descriptions/color-key.njk:17` — Add a deterministic shape-by-input applicability matrix with invalid sentinel values in every field required to be ignored.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8246@3ca70e78b463e3ed95de9ddb784fdbb32d1b4929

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
