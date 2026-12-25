---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the named parameterized diagnostic test with exact expected source locations for multiline… (from web-everything/web-everything#8030 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:247` — Extend the named parameterized diagnostic test with exact expected source locations for multiline, quoted, and aliased values, making location correctness a deterministic test gate.
2. `we:scripts/__tests__/deploy-security.test.mjs:284` — Add a sample with an unlisted value shaped like made-up-secret/r@<40 hex>, and assert for each reporter that at least one sample gives a non-empty failure, so that an empty leak check turns red.
3. `we:scripts/__tests__/deploy-security.test.mjs:409` — Put each real-file check in one named function that returns the told lines, and let both the real test and the leak samples call it. Alternatively add a check:standards rule that refuses expect(refused(FILES, expect(refusedImages(FILES and expect(deployRefuses(source without told in this file.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8030@b368402be58a3dcaa2391476611f251c163fc5c5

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
