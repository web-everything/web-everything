---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Extend the deterministic runtime-value test matrix to cover explicit unknown and any alongside mi… (from web-everything/web-everything#8098 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/genWrapper.mjs:262` — Extend the deterministic runtime-value test matrix to cover explicit unknown and any alongside missing and inherited types, asserting rejection diagnostics and boolean absence.
2. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:25` — Add a deterministic contract-to-manifest test asserting dropdown's options attribute type and the parsed field's readonly status.
3. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:27` — Add a deterministic comment-invariance test asserting identical inherited React types and Vue constructors with and without surrounding comments.
4. `we:scripts/gen-wrapper/genWrapper.mjs:304` — Parse with `ScriptKind.TSX`, and add this payload to the 'writes nothing that stands beside a type' cases. For the whole class, have `generateWrapper` parse its finished source in the target's own mode and refuse it unless there are no parse errors and only the expected top-level statements.
5. `we:scripts/gen-wrapper/genWrapper.mjs:305` — Refuse a type tree that contains JSDoc type nodes, and run every type text in the tests that is expected to be written through esbuild with the `tsx` loader. The same check of the finished source as for the first finding would also catch it.
6. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:26` — A card check that each acceptance item marked done names its test case, so that the item and the assertion are read side by side.
7. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:25` — Add a contract-test gate named 'dropdown exposes textual options and a read-only options field' that loads the repository contract and asserts both properties.
8. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:27` — Add the named parameterized test to we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs, asserting a string annotation in React and String constructor without loose conversion in Vue, and run it in the existing test gate.
9. `we:scripts/gen-wrapper/genWrapper.mjs:469` — Extend the named restoration test to re-supply the clamped value and then omit that same property while its constraint remains; assert the setter call count and reported errors.
10. `we:backlog/8773-the-wrapper-generator-keeps-every-attribute-name-as-the-mani.md:27` — Add a named parameterized test for A9 that asserts React retains the string annotation and Vue uses String after surrounding comments are removed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8098@5b8ec4a5cc2a539b05b9f419527f837946d33394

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
