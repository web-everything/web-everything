---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# The boundary check knows timers taken over later, and says what it does with a replaced file

Three forms in which a file with its own timer name takes the global one over later pass the boundary check; and its text about a file replaced by renaming says more than the check does.

## Acceptance

- [A1] **Executable** — `npx vitest run constellation-boundary` (we:scripts/lib/__tests__/constellation-boundary.test.mjs) has a case "counts a global timer that a file with its own timer name takes over later": code run from a text through such a timer is a finding, in each of the three forms that pass today. It fails before this item lands.
- [A2] A file with its own timer that never touches the global one still has no finding.
- [A3] For a file that is replaced by renaming right after it is opened, the check and the text at the head of we:scripts/lib/constellation-boundary.mjs say the same. Today the check refuses it, and the text says that it is read whole. The next run reads the new file either way.
- [A4] A file's own timer name exempts only the calls that really use it, and code in a text is a finding in the blocked home however the text reaches what runs it, or the head of the module names the form as not seen. Each has a test, and no file of today gets a new finding.
- [A5] What the check can read of a file that is loaded counts as imported, also if the rest is computed: the fixed beginning of a computed path that already names a whole file, however the rest is joined or changed, and a fixed import in a text that is run as code. Test code that other code imports in such a way counts as used, also from another home. A form that stays unseen is named at the head of the module.

## Non-goals

- [N1] Following a timer through other files.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — files are parsed, nothing from them is run.
2. **Truncated reads** — a file that can't be read whole is refused by name, as today.
3. **Shared state files** — n/a: it writes none.
4. **Fail closed** — a form that can't be followed counts as a finding.
5. **Identity scoping** — n/a: no accounts.
6. **State over time** — a file that changes in place while it is read is refused, as today.
7. **Who wrote it** — n/a: no authorship is read.

## Duplicate admission

No card covers timers that a file takes over from the global object after it declared its own, nor the words about a file replaced by renaming; both were left by the follow-up on web-everything#8093.
