---
bornAs: xy73ki7
kind: task
status: open
scope: ["we:src/_data/plugs/"]
dateOpened: "2026-12-25"
tags: []
---

# A retired plug's page should not show the badge Concept

The CustomTemplateDirective page still shows the badge Concept, because its record keeps status concept and replacedBy is not rendered; CustomTemplateType has no plug page. Data is under we:src/_data/plugs/. Left to file by #8755.

## Acceptance

- [A1] **Executable**: a test under we:scripts/__tests__/ fails while the built page of a plug with `replacedBy` shows the badge Concept.

## Non-goals

- [N1] Changing Frontier UI's classes.

## Edge cases this change must handle

1. **Untrusted text**: n/a: repository content.
2. **Truncated reads**: n/a: none.
3. **Shared state files**: n/a: none.
4. **Fail closed**: the test fails if the page is not built or found.
5. **Identity scoping**: n/a: none.
6. **State over time**: n/a: none.
7. **Who wrote it**: n/a: none.
