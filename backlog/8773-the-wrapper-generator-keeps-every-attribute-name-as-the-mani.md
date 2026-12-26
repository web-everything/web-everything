---
bornAs: xw3dra3
kind: story
size: 2
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# The wrapper generator keeps every attribute name as the manifest has it

we:scripts/gen-wrapper/genWrapper.mjs writes an attribute's name in capitals for React. A name with a letter such as é reaches the element changed, because HTML lowers only ASCII letters. The generator keeps such names, or refuses them with a clear message, for React and Vue. No element of ours has such a name today.

The same reading leaves four odd types open. Each needs a contract that none of our blocks has: A4 to A7.

## Acceptance

- [A1] **Executable** — `npx vitest run scripts/gen-wrapper` has a case "keeps an attribute name with letters outside ASCII": for an attribute `café` the React wrapper writes a key that HTML stores as `café`, and the Vue wrapper names `café`. It fails before this item lands.
- [A2] **Executable** — the same command has a case for names with a character that an attribute name or a quoted key can't hold: the generator refuses them with a message that names the element, for both targets.
- [A3] A React key in plain ASCII letters keeps the spelling that web-everything#8073 chose: first letter small, the rest capitals.
- [A4] A type that is only a name, such as `Row`, is either looked up or refused with a message that names the attribute; today it is written as text.
- [A5] A list or an object for an attribute whose field is private or not declared is refused with a message; today it is written as text.
- [A6] In Vue, `false` for an attribute that has neither a type nor a field removes the attribute; today the text "false" is written.
- [A7] The contract of `dropdown` says `string` for `options` beside a field that is a list. Decide which of the two is meant, and let the contract say it.

## Non-goals

- [N1] The name of the wrapper's own prop, which is made from the attribute's name.
- [N2] Other questions of how values are written than those in A4 to A7.

## Edge cases this change must handle

1. **Untrusted text** — a name comes from a manifest; it is written as a quoted string or refused, never pasted.
2. **Truncated reads** — n/a: the generator gets a manifest that is read already.
3. **Shared state files** — n/a: it writes none.
4. **Fail closed** — a name that can't be written makes the generation fail with a message.
5. **Identity scoping** — n/a: no accounts.
6. **State over time** — n/a: one run, one result.
7. **Who wrote it** — n/a: no authorship is read.

## Duplicate admission

No card covers how genWrapper writes attribute names outside plain ASCII letters; found by the review of web-everything#8073
