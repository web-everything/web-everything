---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/picture-pair-harness-contract.md", "we:conformance-vectors/__tests__/picture-pair.vectors.test.ts", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/picture-pair.write-probe.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic table-driven tests for each classification branch and require them in the confo… (from web-everything/web-everything#8061 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/picture-pair-harness-contract.md:106` — Add deterministic table-driven tests for each classification branch and require them in the conformance test gate; this guard needs a backlog filing.
2. `we:conformance-vectors/__tests__/picture-pair.vectors.test.ts:49` — Extend the named test with missing or incorrect pinch/modal observations, asserting failure without exclusions and success with them, and run it in the conformance gate; this guard needs a backlog filing.
3. `we:conformance-vectors/detail-panel.vectors.ts:52` — Make `broken()` in the detail panel test call `judgeDetailPanel(...).wrong`, as the picture pair test already does with `judgePicturePair`. Add a check that a suite test does not re-implement a judge its vectors file exports.
4. `we:conformance-vectors/__tests__/picture-pair.write-probe.ts:144` — Add a way to `we:picture-pair-held-write.spec.ts`: written and taken back in an open tree declared in HTML before the mark. For the whole class, run a mutation check over the write probe that requires a red test for each removed statement.
5. `we:conformance-vectors/__tests__/picture-pair.write-probe.ts:51` — Add the case with an attribute write between the removal and the re-insertion to the write probe's unit test. The same mutation check over the write probe would catch this class.
6. `we:conformance-vectors/detail-panel.vectors.ts:49` — Throw when `typeof seen.readEveryRowAtOpen !== 'boolean'`, as `judgePicturePair` does for an unknown `takenOut` key, with a named test for `{}`.
7. `we:conformance-vectors/__tests__/picture-pair.vectors.test.ts:49` — Strengthen the named test with mismatching pinch/modal observations and explicit verdict assertions for default and supplied exclusions, making removal of the exclusion filter fail deterministically.
8. `we:conformance-vectors/picture-pair-harness-contract.md:104` — Add a deterministic frame-trace decision helper and table-driven tests for timing, consecutive hits, missing screenshots, hidden content, and definite-hit precedence.
9. `we:conformance-vectors/__tests__/picture-pair.vectors.test.ts:48` — Add deterministic assertions using deliberately incorrect modal and pinch observations, and a targeted mutation check that removing the exclusion filter makes the named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8061@bb8ad8085509eeeee807523aa676a396186378c5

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
