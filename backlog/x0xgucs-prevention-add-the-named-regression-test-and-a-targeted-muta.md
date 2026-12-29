---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/picture-pair.vectors.ts", "we:src/_includes/block-descriptions/input-family.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/button.vectors.ts", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/picture-pair.vectors.test.ts", "we:conformance-vectors/__tests__/picture-pair.vectors.test.mjs", "we:conformance-vectors/__tests__/button.vectors.test.mjs", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the named regression test and a targeted mutation gate that removes the sentinel-rejection co… (from web-everything/web-everything#8169 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/picture-pair.vectors.ts:92` — Add the named regression test and a targeted mutation gate that removes the sentinel-rejection condition.
2. `we:src/_includes/block-descriptions/input-family.njk:21` — Add a parameterized native-input comparison test and require changed behavioral contracts to reference named tests.
3. `we:src/_includes/block-descriptions/record-table.njk:106` — Add the named lifecycle test and require behavioral integration instructions to reference their conformance cases.
4. `we:conformance-vectors/button.vectors.ts:16` — Add a faulty sample to we:button.fixture.ts that gives a refused address each of the extra roles, with its lines in we:plain-parts-harness-contract.md. For the whole class, add a suite gate that requires every entry of a `noRoles` list to be broken by at least one faulty sample, as record-list already does per key.
5. `we:conformance-vectors/detail-panel.vectors.ts:147` — Take the observed keys into a Map once at the top of judgeDetailPanel, as judgePicturePair does, and add a shared test that wraps every observed key in a counting getter and expects exactly one read per key for each exported judge.
6. `we:conformance-vectors/picture-pair.vectors.ts:92` — Add a test that judges a copy of a case whose expected value is itself 'not settled' and requires passed: false. A mutation-test run over the judge functions would catch this class of guard with no test.
7. `we:conformance-vectors/__tests__/picture-pair.vectors.test.ts:48` — Add the distinguishing named regression test to the automated conformance suite, using matching sentinel values in observed and expected data.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8169@06aa5a914a871378ec29cbcf7096cb713f322008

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
