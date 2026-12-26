---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Export the final check as a function of (source, target) and add a named test that gives it a wra… (from web-everything/web-everything#8099 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/genWrapper.mjs:643` — Export the final check as a function of (source, target) and add a named test that gives it a wrapper with one extra valid statement, such as `added(1);`, and expects a refusal. For the class: a mutation run over the `throw` guards of scripts/gen-wrapper that fails when removing a condition leaves the suite green.
2. `we:scripts/gen-wrapper/genWrapper.mjs:231` — In readFile, pass `{ languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone }`; with that setting TypeScript parsed every hanging text I tried without errors. Add a named test with `{\n  /** note-*/\n  a: string }`, run in a child process with a time limit, because a test in the same process would hang too. A lint rule could require jsDocParsingMode wherever createSourceFile reads text from a manifest.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8099@9d2ccfc8a71c885a6dc8d44e58b132413249b9df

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
