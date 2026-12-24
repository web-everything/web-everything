---
kind: story
size: 8
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/detail-panel-harness-contract.md"]
dateOpened: "2026-12-24"
tags: []
---

# Detail panel: the conformance cases still to come

The detail panel's suite (`we:conformance-vectors/detail-panel.vectors.ts`, rules DP-1 to DP-12) does not grade all that the rules promise. The review of web-everything/web-everything#7965 asked for coverage. `we:conformance-vectors/detail-panel-harness-contract.md` lists what is not graded.

Add the cases in this order. The names are the review's proposals, after `detail-panel/`.

1. **Unsaved text (DP-7).** `unsaved/navigation-outcomes`, `unsaved/change-detection-and-saved`, `unsaved/reload-preserves-edits`, `unsaved/restore-before-confirmation`, `unsaved/document-exit-warning`.
2. **Loading and out-of-order answers (DP-9).** `loading/failure-and-retry`, `loading/late-answer-cannot-replace-current`, `loading/title-and-status`, `content/header-and-list-stay-put`.
3. **History and address (DP-3 to DP-6).** `address/default-and-custom-prefix`, `address/shared-record-opens`, `address/filter-survives-close-and-back`, `history/reload-retains-ownership`, `history/in-panel-back`, `closing/platform-back-versus-escape` (needs a device).
4. **Focus (DP-2, DP-8).** `focus/return-fallbacks`, `size/preserves-position-and-focus`.
5. **The element's API.** `api/binding-and-reflected-state`, `api/load-lifecycle`, `api/methods-and-row-refresh`, `api/change-event`.
6. **Forms, names and small screens (DP-1, DP-10 to DP-12).** `forms/container-and-property-boundaries`, `accessibility/roles-names-current-row`, `small/keyboard-table-and-reduced-motion`.
7. **Links (RV-6 to RV-8).** `links/other-schemes-and-disguised-spellings`, `links/address-with-password`, `links/opening-protected` (the target gets no handle on the page and no referrer beyond the origin), `links/foreign-address-shown`.

Each case comes with its faulty sample and leaves the "Not graded" list.

## Acceptance

- [A1] **Executable**: the cases of group 1 (`unsaved/navigation-outcomes`, `unsaved/change-detection-and-saved`, `unsaved/reload-preserves-edits`, `unsaved/restore-before-confirmation`, `unsaved/document-exit-warning`) are in the suite by name and pass on an implementation, and each faulty sample fails its case.
- [A2] **Executable**: every case of groups 2 to 7, the links group (7) among them, is in the suite by name, or has a card of its own.

## Non-goals

- [N1] New `check:standards` rules or a manifest that maps rules to cases.

## Edge cases this change must handle

1. **Untrusted text**: n/a: the cases are fixed data.
2. **Truncated reads**: n/a: no file is read by the change.
3. **Shared state files**: n/a: none.
4. **Fail closed**: a case that no driver has proven with its faulty sample does not count.
5. **Identity scoping**: n/a: none.
6. **State over time**: late and out-of-order answers are cases of group 2.
7. **Who wrote it**: n/a: none.
