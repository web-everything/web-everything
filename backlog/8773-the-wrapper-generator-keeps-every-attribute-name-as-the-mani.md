---
bornAs: xw3dra3
kind: story
size: 2
status: open
scope: ["we:scripts/gen-wrapper/genWrapper.mjs", "we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# The wrapper generator: what odd attribute names and types still leave open

web-everything#8073 made we:scripts/gen-wrapper/genWrapper.mjs keep attribute names with letters outside ASCII, refuse names that can't be written, and read an attribute without a type as the type of its field. This item adds the one test that is missing (A1) and settles the odd types that are left (A4 to A6, A8). None of our contracts has such a type. A7 is a question about our own contract of `dropdown`.

A1 to A6 and A8 are done; `npx vitest run scripts/gen-wrapper` has a case for each. Open is A7: the contract of `dropdown` has to say that the list is read-only, once the manifest generator reads that word. Open is also A9.

## Acceptance

- [A1] **Executable** — `npx vitest run scripts/gen-wrapper` has a case "keeps an attribute name with letters outside ASCII": for an attribute `café` the React wrapper writes a key that HTML stores as `café`, and the Vue wrapper names `café`. It fails before this item lands.
- [A2] **Executable** — the same command has a case for names with a character that an attribute name or a quoted key can't hold: the generator refuses them with a message that names the element, for both targets.
- [A3] A React key in plain ASCII letters keeps the spelling that web-everything#8073 chose: first letter small, the rest capitals; a name of one letter becomes that capital.
- [A4] A type that is only a name, such as `Row`, is either looked up or refused with a message that names the attribute; today it is written as text.
- [A5] A list or an object for an attribute without a type of its own, whose field is private, read-only, static or not declared, is refused with a message; today it is written as text.
- [A6] In Vue, `false` for an attribute that has neither a type nor a field removes the attribute; today the text "false" is written.
- [A7] The contract of `dropdown` says `string` for `options` beside a field that is a list. Decide which of the two is meant, and let the contract say it. Decided: the attribute is a text, a reference or JSON, and the list made from it is read-only from outside.
- [A8] For an attribute without a type of its own, the React wrapper names the type of its field. A field type that can't be read is refused with a message that names the element, and a type that is only a name is imported or written as `unknown`; today the first gives a wrapper that doesn't parse and the second names a type that isn't imported.
- [A9] An attribute without a type of its own whose field has a plain type with a note (`string // note`) gets the type without the note, in React and Vue; today it takes text, numbers and booleans.

## Non-goals

- [N1] The name of the wrapper's own prop, which is made from the attribute's name.
- [N2] Other questions of how values are written than those in A4 to A8.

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
