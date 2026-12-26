---
bornAs: xni0x1j
kind: story
size: 1
status: open
scope: ["we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# A warning callback's answer that nobody can watch: say the limit where the code is

Remote exec watches the answer of a warning callback and of the warning sink, so that a rejected promise does not end the process. One form stays: a native promise whose constructor property throws and can not be redefined. Only code in our own process can make it. The code should say so, and a test should hold that the warning itself is saved.

## Acceptance

- [A1] **Executable** — `npx vitest run heavy-admission-outside-words` (we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs) has a case "a warning is saved when nobody can watch the callback's answer": the callback returns such a promise, and the warning is still handed to the sink once.
- [A2] The comment at the place in we:scripts/readiness/remote-exec.mjs that watches the answer names this one form as not watched, and why: awaiting it, wrapping it in a new promise and resolving with it all leave it unwatched.
- [A3] Every form that is watched today stays watched, and the tests of it stay as they are.
- [A4] **Executable** — the same file has a case "a refused sibling with a cause keeps no name that is not a path": in a detail of the form `<name> cause=<label>` a name that has the form of a key is withheld, and the label is kept. Without the name's check in we:scripts/readiness/heavy-admission.mjs (`keptFileDetail`) the case is red.
- [A5] **Executable** — its table of withheld forms has a name with a line break at its end. The code withholds it today; the case holds that.

## Non-goals

- [N1] No handler for the whole process: it would hide real faults elsewhere.

## Edge cases this change must handle

1. **Untrusted text** — n/a: the answer of another machine is text or JSON, which can't hold a promise.
2. **Truncated reads** — n/a: nothing is read.
3. **Shared state files** — n/a: none are written.
4. **Fail closed** — the warning is saved before the answer of the callback is looked at.
5. **Identity scoping** — n/a: callback and sink belong to the program that calls them.
6. **State over time** — n/a: nothing is kept.
7. **Who wrote it** — only code inside our own process can return such a promise.

## Duplicate admission

No card names the warning callback or the sink of remote-exec; #8097 repaired every form that ordinary code can return and leaves one that only code written for it can
