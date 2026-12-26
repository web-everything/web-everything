---
bornAs: xjqpckm
kind: story
size: 2
status: open
scope: ["we:scripts/ci/check-packed-package.mjs", "we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# The check of a packed package refuses odd entry maps and types that nobody declares

we:scripts/ci/check-packed-package.mjs reads a packed package before it may be published. It accepts an entry map with a number as a condition, which Node refuses, and a type import through the package's own name whose entry has no declaration. The check refuses both, with a message that names the place. Nothing is published today.

## Acceptance

- [A1] **Executable** — `npx vitest run deploy-security` (we:scripts/__tests__/deploy-security.test.mjs) has a case "refuses numeric export condition keys": an `exports` map with a number as a condition is refused, also inside another condition. It fails before this item lands.
- [A2] **Executable** — the same command has a case "refuses a type self-import whose export has no declaration": a source file that takes a type through the package's own name is refused if that entry has neither source nor a declaration, as a relative import is today.
- [A3] A key in `imports` that starts with `#/` is refused with a message, because Node 22 doesn't load it and Node 26 does; the head of we:scripts/ci/check-packed-package.mjs says so.
- [A4] The package that the check passes today still passes.

- [A5] A target in `imports` that is an odd package name (with a `%`, a backslash, or a scope without a name) is refused with a message; today it passes and fails only when that name is imported.
- [A6] The twelve forms of `imports` that the head of the script lists as judged otherwise than by Node 22 and 26 are each either repaired or kept with their reason. Six pass although Node fails on them at the import; six are refused although Node loads them.

A1 to A4 come with web-everything#8077. A5 and A6 are left for later.

## Non-goals

- [N1] Rules for entry maps that Node itself accepts.
- [N2] Publishing: this item changes only what the check refuses.

## Edge cases this change must handle

1. **Untrusted text** — the manifest is read as data; a message names the key, and nothing from it is run.
2. **Truncated reads** — a manifest or file that can't be read whole fails the check, as today.
3. **Shared state files** — n/a: it writes none.
4. **Fail closed** — a form the check doesn't know is refused.
5. **Identity scoping** — n/a: no accounts.
6. **State over time** — n/a: one package, one result.
7. **Who wrote it** — n/a: no authorship is read.

## Duplicate admission

No card covers which entry maps and type imports we:scripts/ci/check-packed-package.mjs refuses; found by the review of web-everything#8077
