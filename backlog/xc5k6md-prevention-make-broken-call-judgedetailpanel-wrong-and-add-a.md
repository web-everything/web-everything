---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/picture-pair.write-probe.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Make broken() call judgeDetailPanel(...).wrong, and add a check that a suite test does not re-imp… (from web-everything/web-everything#8061 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.vectors.ts:52` — Make `broken()` call `judgeDetailPanel(...).wrong`, and add a check that a suite test does not re-implement a judge that its vectors file exports.
2. `we:conformance-vectors/__tests__/picture-pair.write-probe.ts:144` — Add a way to we:picture-pair-held-write.spec.ts: written and taken back in an open tree declared in HTML before the mark. For the class, run a mutation check over the write probe that requires a red test for each removed statement.
3. `we:conformance-vectors/__tests__/picture-pair.write-probe.ts:51` — Add a unit case with an attribute write between the removal and the re-insertion in the go-round shape. The same mutation check over the write probe would catch the class.
4. `we:conformance-vectors/detail-panel.vectors.ts:49` — Throw when `typeof seen.readEveryRowAtOpen !== 'boolean'`, with a named test that passes `{}`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8061@31d6cfc5aea33fb901709aa39ceeab7b7b794e5d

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
