---
kind: story
size: 3
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Move the whole-file check into a small exported function and test it directly: a source with one… (from web-everything/web-everything#8099 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8099's review (reviewed head `87a3e47b5c085709784e5f777b5e6ecd2c0d84ea`) to prevention-outstanding by naming a guard neither captured nor filed:
1. `we:scripts/gen-wrapper/genWrapper.mjs:628` — Move the whole-file check into a small exported function and test it directly: a source with one extra statement, one with a variable that is not `$text`, and one that is valid only as .ts or only as .tsx. As a class guard, run a mutation check over the refusal conditions in scripts/gen-wrapper that fails when a removed condition reddens no test.
2. `we:scripts/gen-wrapper/genWrapper.mjs` — Add a parameterized regression test for U+200C and U+200D in property type identifiers, asserting successful generation and parsing; share the identifier-character definition across validators.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 3 → #5473.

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
