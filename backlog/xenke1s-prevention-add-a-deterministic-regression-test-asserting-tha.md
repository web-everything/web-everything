---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic regression test asserting that quoted secret-like text leaves rights unchange… (from web-everything/web-everything#8019 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:289` — Add a deterministic regression test asserting that quoted secret-like text leaves rights unchanged while a real secret reference in the same expression is detected.
2. `we:scripts/__tests__/deploy-security.test.mjs:186` — Add a named discovery regression test with an arbitrary-extension workflow fixture, asserting both its inclusion in the discovered files and detection of its unpinned action.
3. `we:scripts/__tests__/deploy-security.test.mjs:249` — In `unlistedPins`, report every outside `uses` that PINNED accepts and that is not a row of ACTIONS (or an entry of IMAGE_DIGESTS for docker images). Add a named fixture 'refuses a docker action by digest that is not listed'.
4. `we:scripts/__tests__/deploy-security.test.mjs:18` — Two named cases in this file: one for the file selection with a workflow file of another ending (with the name filter split out as a function), and one that passes a self-referencing YAML anchor to `rightsOf` and expects the 'holds itself' message.
5. `we:scripts/__tests__/deploy-security.test.mjs:334` — Add the job's `environment` to what `rightsOf` returns and to RIGHTS, so that a removed or changed environment is red like a changed permission. This belongs to the remaining work of card 3810.
6. `we:scripts/__tests__/deploy-security.test.mjs:187` — Add a deterministic discovery test with YAML and non-YAML filenames plus a directory, asserting that every file and no directory is returned.
7. `we:scripts/__tests__/deploy-security.test.mjs` — Add a deterministic regression test asserting that quoted secret-like text leaves rightsDiff empty, while an actual reference in the same expression is detected.
8. `we:scripts/__tests__/deploy-security.test.mjs` — Add a deterministic discovery test using a fixture directory containing an extensionless file, a non-YAML extension, and a directory; assert that both files are included and the directory is excluded.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8019@53d5c66c31aade482fd2aa477d030bf069840294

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
