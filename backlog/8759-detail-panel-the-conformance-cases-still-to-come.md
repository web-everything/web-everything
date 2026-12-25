---
bornAs: x9dp4nl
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
2. **Loading and out-of-order answers (DP-9).** `loading/failure-and-retry`, `loading/late-answer-cannot-replace-current`, `loading/title-and-status`, `content/header-and-list-stay-put`, `content/order-and-missing-values`, `content/optional-page-link`.
3. **History and address (DP-3 to DP-6).** `address/default-and-custom-prefix`, `address/shared-record-opens`, `address/new-tab`, `address/filter-survives-close-and-back`, `history/reload-retains-ownership`, `history/forward`, `history/in-panel-back`, `history/no-stacked-panels`, `closing/drag`, `closing/escape-focus-states`, `closing/consumed-escape`, `closing/platform-back-versus-escape`, `closing/screen-reader-dismissal` (the last two need a device or emulator).
4. **Focus (DP-2, DP-8).** `focus/return-fallbacks`, `size/preserves-position-and-focus`, `focus/reselect-open-row`, `focus/replacement-record`, `focus/drawer-opening`, `focus/shared-address-and-follow`, `focus/preserve-and-scroll-only-if-needed`.
5. **The element's API.** `api/binding-and-reflected-state`, `api/load-lifecycle`, `api/methods-and-row-refresh`, `api/change-event`, `api/styling-contract`.
6. **Forms, names and small screens (DP-1, DP-10 to DP-12).** `forms/container-and-property-boundaries`, `forms/coverage-and-sheet-height`, `accessibility/roles-names-current-row`, `small/keyboard-table-and-reduced-motion`, `gestures/control-handle-and-edges`.
7. **Links (RV-6 to RV-8).** `links/other-schemes-and-disguised-spellings`, `links/address-with-password`, `links/opening-protected` (the target gets no handle on the page and no referrer beyond the origin), `links/foreign-address-shown`.
8. **Shared rules (PP-3 to PP-5, RV-11).** `shared/plain-parts-and-record-rules`.
9. **Words.** `words/meaning`.

**Groups 1 to 8 are written** (2026-12-24): their cases are in the suite under the names above, one case for each
outcome (for example `unsaved/navigation-outcomes/close-keep`), with their steps, keys and faulty samples in the driver
contract. **Proof (updated 2026-12-25):** Frontier UI passes the suite in Chromium on its main since its #203 (1af495b): 1,214 passed, 35 skipped, including the later cases on unsaved text and `onPageBefore`. The skipped ones need a device or an emulator, or wait for the open question. The additions of #8013 are not in that proof yet (Frontier UI reports their drivers green in its #205). The cases of `closing/platform-back-versus-escape` that send a
close request, and those of `closing/screen-reader-dismissal`, also need the device or emulator.

**Faulty samples, groups 3 to 8 (2026-12-25):** Frontier UI's full run shows that each faulty sample fails its cases and keys in Chromium, apart from `closing/drag`, the cases that send a close request, `closing/screen-reader-dismissal` and the on-screen keyboard steps. Record: `MESA-COMMIT 20261225-081109-frontierui-07a1f980` (exit 0, 2,274 passed, with the cases of #8013). The driver merged in frontierui #208.

`words/meaning` (group 9) is **not a graded case**: what words mean needs a reader. It is the list of questions under
"Words: for a reader" in the driver contract.

**What is left for this card:**

- proof on a device or emulator, for the cases that send a close request, the case with the on-screen keyboard and the
  touch gestures;
- for `closing/drag` (Frontier UI's panel has no drag), the cases that send a close request, `closing/screen-reader-dismissal` and the on-screen keyboard steps: proof that the cases pass and that each faulty sample fails them;
- a recorded reader check of the questions of group 9;
- `unsaved/document-exit-warning`, which waits for the open question below.

`unsaved/document-exit-warning` is **not written**: DP-7 gives the warning on leaving the page to the page, so no part
can be graded by it. **Open question for the rule:** should the part offer the warning, or tell the page that text is
unsaved? Today the page has no way to ask the part.

All names above are **planned** until a driver has run them, not implemented or proven. Each case comes with steps, observable assertions and a faulty sample. It leaves the "Not graded" list only when its driver has demonstrated that failure. Device-dependent cases additionally need the device or emulator result; a scripted close is insufficient.

## Observations required by the planned cases

The driver contract must define how to read these observations independently of expected values before the cases count:

- **Group 1:** for every navigation and closing path, count confirmations and compare edited text, shown record, address and history before and after both stay and discard. Cover unchanged and reverted fields, editable regions, the new baseline after `saved()`, no load or text replacement on unsaved `reload()`, restoration before confirmation after an unholdable move, and the browser-warning request on document exit (not whether the browser displays a warning).
- **Group 2:** control pending, failed and out-of-order loads. Require a useful failure message, a working retry that displays the recovered record, the row title while pending, loading cleared on failure, status announcements and the newest record retained after a stale answer. Compare header visibility and list scroll before and after content scrolling; read content order, missing-value words, and page-link presence both with and without a page address. An empty panel cannot satisfy the failure case.
- **Group 3:** read actual new-tab destinations, initial record, default/custom fragments, all other address components and changed filters after Close and Back. Check history ownership after reload, Forward's address/content agreement, the in-panel Back control's presence/name and one-step effect without history growth, and exactly one panel after internal navigation. Cover drag closure, Escape in the list/panel/on nothing/elsewhere and an already-consumed Escape. Real platform Back and screen-reader dismissal must undo one step and leave content and address in agreement.
- **Group 4:** compare content position, edits and focused element before and after resizing. Assert title focus on reselect, replacement and drawer opening; exercise missing originating row, missing current row and empty-list fallbacks, shared-address opening and following a link. Assert when focus stays outside a pane, unchanged list scroll for a visible return target, and only necessary scrolling for an off-screen target.
- **Group 5:** resolve `for` within the same tree; read `data-form`, `openId` and `form` through open/change/close. Assign `load` late, return synchronously/asynchronously, throw/reject/return null and supply a page-built node; observe abort of obsolete loads. Exercise every public method, `markRow()` after list replacement and bubbling `detail-panel-change` with the actual id or null. Inspect every documented styling piece and change each custom property on the panel itself to observe its effect.
- **Group 6:** vary container room independently of viewport width. Table-drive omitted, invalid and valid width properties and both sides of each configured boundary, using implementation defaults rather than treating the spec's examples as required defaults. Observe pane coverage, dimming, a content-sized sheet with a visible list strip, role/name/current-row/Close name, table-local scrolling, keyboard visibility of field and submit control, and immediate appearance under reduced motion. Exercise the control alternative to every gesture, working-only handles, and left/right/bottom system edges.
- **Group 7:** apply every link check to trail and record-page links: disallowed schemes including `data:` and `vbscript:`, mixed-case and tab-split spellings, credentials (including a username without a password), refused-link words, opener/referrer protection, and visible foreign origin. Assert the allowed http/https path too.
- **Group 8:** enumerate PP-3 to PP-5 and RV-11 individually from their source rules, with observations for each clause; a single group name or one language fixture is not complete coverage.
- **Group 9:** have a reader verify that loading, missing-record, failed-read, retry and refused-link words mean their specified outcomes, with language or human-review evidence recorded separately from structural checks.

## Acceptance

- [A1] **Executable**: the cases of group 1 (`unsaved/navigation-outcomes`, `unsaved/change-detection-and-saved`, `unsaved/reload-preserves-edits`, `unsaved/restore-before-confirmation`, `unsaved/document-exit-warning`) are in the suite by name and pass on an implementation, and each faulty sample fails its case. `unsaved/document-exit-warning` waits for the open question above.
- [A2] **Executable**: every case of groups 2 to 9, the links group (7) among them, is in the suite by name with the observations above and a demonstrated faulty-sample failure, or has a card of its own retaining its name and observations. Record device and reader checks separately; never count an unchecked case as proven.

## Non-goals

- [N1] New `check:standards` rules or a manifest that maps rules to cases. That prevention work has its own card: [we:backlog/8758-detail-panel-require-obligation-to-case-and-proof-mappings.md](8758-detail-panel-require-obligation-to-case-and-proof-mappings.md).

## Edge cases this change must handle

1. **Untrusted text**: n/a: the cases are fixed data.
2. **Truncated reads**: n/a: no file is read by the change.
3. **Shared state files**: n/a: none.
4. **Fail closed**: a case that no driver has proven with its faulty sample does not count.
5. **Identity scoping**: n/a: none.
6. **State over time**: late and out-of-order answers are cases of group 2.
7. **Who wrote it**: n/a: none.
