---
bornAs: xax9fft
kind: story
size: 2
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# The boundary check knows timers taken over later, and says what it does with a replaced file

A file with its own timer name can take the global one over later: a text for it then passes the boundary check, unless the word `import` or `require` stands in the call or the text would load a file. And the check's text about a file replaced by renaming says more than the check does.

## Acceptance

- [A1] **Executable** — `npx vitest run constellation-boundary` (we:scripts/lib/__tests__/constellation-boundary.test.mjs) has a case "counts a global timer that a file with its own timer name takes over later": code run from a text through such a timer is a finding, also if the text loads nothing that the check can see, in each of the three forms that pass today. It fails before this item lands.
- [A2] A file with its own timer that never touches the global one still has no finding.
- [A3] For a file that is replaced by renaming right after it is opened, the check and the text at the head of we:scripts/lib/constellation-boundary.mjs say the same. Today the check refuses it, and the text says that it is read whole. The next run reads the new file either way.
- [A4] Code in a text is a finding in the blocked home however the text reaches what runs it, also through another program as in `node -e`; or the head of the module names the form as not seen, as it does today. Each has a test, and no file of today gets a new finding.
- [A5] Test code that code of another home loads in a way that neither reader of the check can name counts as used, or the head of the module names the form, as it does today: a template with a computed part after the whole file name, a name that is joined from parts, a name that a call changes, and a text with a computed path.
- [A6] A finding for an import that is computed, or that stands in a text that is run, also names each file that the check can still tell. A run that is limited to such a file then fails too.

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
