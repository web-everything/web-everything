---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs", "we:scripts/operations/coroner-extract.mjs", "we:scripts/operations/__tests__/coroner-extract.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Record the touched paths in an array and assert after runCoroner returns that none is under WE_CO… (from web-everything/web-everything#7866 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs:183` — Record the touched paths in an array and assert after runCoroner returns that none is under WE_CORONER_HANDOFF. As a class guard, add a check:standards lint that flags expect() inside an injected io/fs stub function in test files.
2. `we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs:206` — Call coroner.runCoroner(['--supervision','--weekly',`--until=${until}`,'--no-save']) directly and assert the usage error. As a class guard, run the prep's mutant list automatically with one mutant per clause of each compound refusal, and fail when a mutant survives.
3. `we:scripts/operations/coroner-extract.mjs:919` — Add a case that records openSync, readFileSync and readdirSync paths in both modes and asserts the set equals the two handoff files. As a class guard, have the prep gate require each Spec invariant clause to cite a test id.
4. `we:scripts/operations/coroner-extract.mjs:919` — Add the named test with filesystem read spies that reject paths outside the two handoff evidence files, covering both supervision modes, and run it in the existing test gate.
5. `we:scripts/operations/coroner-extract.mjs:919` — Add a deterministic filesystem-spy test that rejects supervision reads outside the allowed handoff inputs, and include it in the test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7866@42c9adb3d6481917cbd438df7b16ce4104f13f16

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
