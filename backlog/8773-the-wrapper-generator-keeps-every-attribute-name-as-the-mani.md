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

web-everything#8073 made we:scripts/gen-wrapper/genWrapper.mjs keep attribute names with letters outside ASCII, refuse names that can't be written, and read an attribute without a type as the type of its field. This item adds the one test that is missing (A1) and settles the odd types that are left (A4 to A6, A8). None of our contracts has such a type. A7 was a question about our own contract of `dropdown`.

A1 to A10 are done; `npx vitest run scripts/gen-wrapper` has a case for each. Open are A11 to A16, which are rare.

## Acceptance

- [A1] **Executable** — `npx vitest run scripts/gen-wrapper` has a case "keeps an attribute name with letters outside ASCII": for an attribute `café` the React wrapper writes a key that HTML stores as `café`, and the Vue wrapper names `café`. It fails before this item lands.
- [A2] **Executable** — the same command has a case for names with a character that an attribute name or a quoted key can't hold: the generator refuses them with a message that names the element, for both targets.
- [A3] A React key in plain ASCII letters keeps the spelling that web-everything#8073 chose: first letter small, the rest capitals; a name of one letter becomes that capital.
- [A4] A type that is only a name, such as `Row`, is either looked up or refused with a message that names the attribute; today it is written as text.
- [A5] A list or an object for an attribute without a type of its own, whose field is private, read-only, static or not declared, is refused with a message; today it is written as text.
- [A6] In Vue, `false` for an attribute that has neither a type nor a field removes the attribute; today the text "false" is written.
- [A7] The contract of `dropdown` says `string` for `options` beside a field that is a list. Decide which of the two is meant, and let the contract say it. Decided: the attribute is a text, a reference or JSON, and the list made from it is read-only from outside. The case "takes the options of our own dropdown contract as text, and never sets the list" holds the first half; the contract says `readonly` now, and the case "refuses to set a list that the contract calls read-only" holds the second (we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs).
- [A8] For an attribute without a type of its own, the React wrapper names the type of its field. A field type that can't be read is refused with a message that names the element, and with a type that is only a name the attribute takes `string | number | boolean | null`, as that is what it can hold; before, the first gave a wrapper that doesn't parse and the second named a type that isn't imported. The case is "writes text, numbers and booleans to an attribute whose type is not known, and refuses the rest".
- [A9] An attribute without a type of its own whose field has a plain type with a note (`string // note`), a decimal (`1.5`) or a minus (`-1`) gets that type, without the note, in React and Vue; before, it took text, numbers and booleans. The case is "inherits the plain type of a field without the notes around it".
- [A10] A key `loose` on an attribute of the manifest has no effect; before, it loosened the type in the wrapper. The case is "does not ask the manifest whether an attribute is loose".
- [A11] A value that a listener of the page sets while the wrapper itself writes stays in every case. Today the first value may be written over it in three: in the draw in which the property is left out; in the draw in which the limit that holds the value back is left out too, where a change of that limit has not moved the value before; and where the page sets just the value that waits, a value that is given or a first value that is written in the same draw. A first value that a changed limit holds back is not brought back where the element keeps the value beside the limit and not on it, such as the last step below `max`, or rounds it on the way back. Planned test case: "keeps every value that a listener sets while another property is written" (same file).
- [A12] Notes inside a type are not written into the wrapper; today they are. Planned test case: "writes no note from inside a type into the wrapper" (same file).
- [A13] A component named `Map`, `Set`, `Object`, `String` or `React` is refused, or gets a wrapper that works; today its name hides the one that the wrapper uses. Planned test case: "refuses a component whose name hides one that the wrapper uses, or gives it a wrapper that works" (same file).
- [A14] A property that never takes its first value back reports that once; today it does so again in each later draw in which another property is left out. Planned test case: "reports a property that never takes its first value back only once" (same file).
- [A15] A type with a name that TypeScript's parser lets pass but no file can hold, such as `default` or `[readonly?: string]`, or with `in` before a type parameter (`<in T>(a: T) => void`), is refused with the name of the element; today the wrapper is written and the build stops at it. Planned test case: "refuses a type name that the parser lets pass but no file can hold" (same file).
- [A16] These valid types are refused for a property or an event in React, and the message says that they are not one TypeScript type: an import type (`import('x').Row`, `typeof import('x')`), a parameter that is taken apart (`({ a }: Row) => void`), `get` and `set` in an object type, a negative number as a key (`{ [-1]: string }`) and a name written with an escape. Each is either written, or refused with a message that says that the generator does not write it. Planned test case: "says of a valid type that is not on the list that the generator does not write it" (same file).

## Non-goals

- [N1] The name of the wrapper's own prop, which is made from the attribute's name.
- [N2] Other questions of how values are written than those in A4 to A8.
- [N3] A known limit of the Vue wrapper, for an element that is defined after it is drawn: whatever a page sets by hand on a given property between the last draw and the moment the browser tells the wrapper of the definition, also before the definition itself, is written over once, with the given value, at the next draw. The wrapper can't tell such a change from one that the definition made, and giving back what a definition replaced matters more often. Later changes stay, except on a property that could not be read at that moment: its own default can't be told from a later change, so it is written once with the given value too.

## Edge cases this change must handle

1. **Untrusted text** — a name comes from a manifest; it is written as a quoted string or refused, never pasted.
2. **Truncated reads** — n/a: the generator gets a manifest that is read already.
3. **Shared state files** — n/a: it writes none.
4. **Fail closed** — a name that can't be written makes the generation fail with a message.
5. **Identity scoping** — n/a: no accounts.
6. **State over time** — n/a: one run, one result.
7. **Who wrote it** — n/a: no authorship is read.

## Review prevention follow-ups (PR #8391)

- Pre-definition mutations now have deterministic array and nested-object regression cases: "a supplied value mutated before definition keeps its identity without resetting a later choice: %s". They retain the supplied reference through upgrade and assert that the next draw neither invokes its setter nor resets an unwrapped choice. Definition-time comparisons use the retained value; later setter repairs still compare saved contents.
- "a write that is refused is tried once at each draw, also while others are mended" now checks a second unchanged draw, exactly one additional setter attempt, and the same reported error. Keep both regressions in the generator test gate (`we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs`).
- Open prevention follow-up from the advisory security review: add a `check:standards` rule that reads `Planned test case: "…"` in a card's Acceptance section and refuses to close the card if the named test is absent from the referenced test file. A11 to A16 remain open; recording this follow-up does not claim those behaviors or their planned tests are implemented.
- Linked object comparisons now have a property-read budget test for a parent with 200 children, for both stable and fresh-copy getters. Follow-up: apply the same deterministic work-budget check to other graph comparisons in generators.
- Mutually resetting setters now have a named test in both manifest orders, with an exact write count and a fail-fast counter. Follow-up: mutation coverage of the generated wrapper's loop bounds must make this test fail when the bound is removed or loosened.
- Console device names now have CLI tests for `CONIN$`, `CONOUT$`, mixed case, extensions and spaces before an extension, asserting that existing output survives rejection. Follow-up: share reserved-filename validation wherever a generator writes manifest-derived file names, and enforce its use in standards checks.
- Numbered device names have named CLI tests for `COM0`/`LPT0`, `COM1`/`LPT1` and `COM9`/`LPT9`, including lowercase extensions and spaces before extensions. The PR #8391 operator rulings mark the COM0/LPT0 findings `not-real`, so the conservative single-digit rejection policy stays. `COM10`/`LPT10` and names extending the prefix are accepted. Follow-up: preserve these explicit boundary cases in the shared reserved-filename helper and its standards check.

## Duplicate admission

No card covers how genWrapper writes attribute names outside plain ASCII letters; found by the review of web-everything#8073
