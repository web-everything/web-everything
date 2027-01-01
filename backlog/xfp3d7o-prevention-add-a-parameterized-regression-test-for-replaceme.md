---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a parameterized regression test for replacement and deletion before path revalidation and run… (from web-everything/web-everything#8328 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/constellation-boundary.mjs:65` — Add a parameterized regression test for replacement and deletion before path revalidation and run it in the existing test gate.
2. `we:scripts/lib/constellation-boundary.mjs:69` — Add BOM-less UTF-16LE and UTF-16BE fixtures with assertions on the parser-error outcome to the existing test gate.
3. `we:scripts/lib/constellation-boundary.mjs:64` — Add a case to the short-read test in which fstatSync reports a smaller size than the bytes read, and expect the 'changed while it was read' failure. For the class: a mutation step over comparison operators on changed lines of guard files in scripts/lib.
4. `we:scripts/lib/constellation-boundary.mjs:69` — Add a test beside the marked UTF-16 case: write we:contracts/x.ts as unmarked utf16le and its swap16 form, and expect 'constellation-boundary-computed'. For the class: a review lens that asks for a test name with each new behaviour sentence in the head comment of a guard.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8328@3d8ec35588b7c1590c1eafcf59f5fe11b67d6898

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
