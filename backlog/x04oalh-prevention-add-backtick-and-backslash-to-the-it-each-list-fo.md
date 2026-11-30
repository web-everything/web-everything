---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/guard-lane-install.test.mjs", "we:scripts/guard-lane-install.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add backtick and backslash to the it.each list. For the class, use one shared shell-metacharacter… (from web-everything/web-everything#7714 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/guard-lane-install.test.mjs:225` — Add backtick and backslash to the it.each list. For the class, use one shared shell-metacharacter fixture for every test of a value interpolated into a hook command.
2. `we:scripts/guard-lane-install.mjs:187` — Add a check:standards lint banning `file://${process.argv[1]}` entry checks in favour of a realpath comparison (as we:guard-lane.mjs does), plus one subprocess smoke test of the installer CLI through a symlinked path.
3. `we:scripts/guard-lane-install.mjs:57` — In the 'refuses an origin with shell metacharacters' test, list every character the shell treats as special inside double quotes (backtick, backslash, $, ", !), or add a property test checking that every character outside ORIGIN_RE is refused and every character inside it is shell-inert.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7714@bebeefbf0cd7f5ee560dc61f3d39b52ef5535f5c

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
