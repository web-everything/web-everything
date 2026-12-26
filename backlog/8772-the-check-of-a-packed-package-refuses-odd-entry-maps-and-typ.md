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

- [A1] **Executable** — `npx vitest run deploy-security` (we:scripts/__tests__/deploy-security.test.mjs) has a case "refuses a number as a condition key in `exports`, as Node does": an `exports` map with a number as a condition inside an entry is refused. It fails before this item lands.
- [A2] **Executable** — the same command has a case "looks for types behind a type import by its own name without a declaration": a source file that takes a type through the package's own name is refused if that entry has neither source nor a declaration, as a relative import is today.
- [A3] A key in `imports` that starts with `#/` is refused with a message, because Node 22 doesn't load it and Node 26 does; the head of we:scripts/ci/check-packed-package.mjs says so.
- [A4] The package that the check passes today still passes.
- [A5] A target in `imports` that is an odd package name (with a `%`, a backslash, or a scope without a name) is refused with a message. Case "refuses an `imports` target that is an odd package name": each such target, and a package name with a `/` behind it, is refused as not in a form Node takes.
- [A6] The forms of `imports` that the head of the script lists as judged otherwise than by Node 22 and 26 are each either repaired or kept with their reason. Some pass although Node fails on them at the import; others are refused although Node loads them. Planned case "judges the listed forms of `imports` as Node does or as the head says": each listed form is asserted to pass or be refused.
- [A7] The forms of `exports` that the head of the script lists as judged otherwise than by Node 22 and 26 (a `*` in a target first) are each either repaired or kept with their reason. Planned case "judges the listed forms of `exports` as Node does or as the head says": each listed form is asserted to pass or be refused, and a `*` target that fits no packed file is refused.

A1 to A4 come with web-everything#8077, A5 with the change that holds `exports` to the same key and target rules. A6 and A7 are left for later.

The lasting way, for later: the check asks Node 22 and Node 26 themselves to resolve every entry of the unpacked package, instead of reading the forms itself.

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
