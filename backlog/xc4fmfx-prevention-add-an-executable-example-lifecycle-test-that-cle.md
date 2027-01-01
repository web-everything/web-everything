---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/plug-descriptions/customattribute.njk", "we:conformance-vectors/behaviours.vectors.ts", "we:conformance-vectors/behaviours-harness-contract.md", "we:conformance-vectors/__tests__/behaviours.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add an executable example lifecycle test that clears ownerElement on attribute removal and assert… (from web-everything/web-everything#8326 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/plug-descriptions/customattribute.njk:142` — Add an executable example lifecycle test that clears ownerElement on attribute removal and asserts cleanup produces no error and leaves no click listener; cache the element needed for cleanup.
2. `we:conformance-vectors/behaviours.vectors.ts:287` — Add the named transition vector and a faulty sample that checks loader demand only during definition, so the existing sample-failure gate enforces this guarantee.
3. `we:src/_includes/plug-descriptions/customattribute.njk:116` — Add two cases, bh-10/a-loader-where-a-class-stands and bh-10/a-second-loader, each with a faulty sample. As a gate for the class: a check that each refusal clause of a rule is listed in the rule table with its own case or a not-graded reason.
4. `we:conformance-vectors/behaviours-harness-contract.md:41` — One assertion in we:behaviours.vectors.test.ts over all cases: the first step is `page` and the last is `wait`.
5. `we:conformance-vectors/behaviours-harness-contract.md:774` — Add the clause to the 'Not graded' cell of BH-3. As a gate: require that each exemption in a key's definition names the rule it exempts, and that this rule's row repeats it.
6. `we:src/_includes/plug-descriptions/customattribute.njk:17` — A check:standards rule that reads each customAttributes.define('<name>') in src/_includes and refuses a name with neither hyphen nor colon or with a capital letter, and that compares the callback's parameters on the two pages with BH-6.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8326@de6a9a2578679d4c00f059a2112aa06981c193e3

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
