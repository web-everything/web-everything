---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/cases/accordion/01-standard.html", "we:src/_layouts/case.njk", "we:src/cases/cases.11tydata.json"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Gate changes with the named browser test accordion_works_without_javascript, running with JavaScr… (from web-everything/web-everything#8025 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/cases/accordion/01-standard.html:27` — Gate changes with the named browser test accordion_works_without_javascript, running with JavaScript disabled and asserting actual open states after each interaction.
2. `we:src/_layouts/case.njk:11` — Add a deterministic case_notice_matches_page_behavior gate that checks rendered notice placement against explicit per-page driver and native-interaction expectations, including the default unlisted-page path.
3. `we:src/_layouts/case.njk:11` — Add a check:standards rule: a src/cases/**/*.html page is in casesThatRun if and only if it has an executable script (no type, a JavaScript type, or module) or is an explicitly declared native-only page. The rule should also fail on listed paths that do not exist.
4. `we:src/cases/accordion/01-standard.html:28` — Add a small Playwright test that opens section 1, then section 2, and asserts that only section 2 is open. Add a check:standards rule that every local script src in src/cases resolves to a served file.
5. `we:src/cases/cases.11tydata.json:3` — Add a build test that asserts the built todo page contains the literal text {{todo/id}}.
6. `we:src/cases/accordion/01-standard.html:3` — Add the proposed browser test with JavaScript disabled to the required case-page checks.
7. `we:src/_layouts/case.njk:11` — Require a rendered-case test matrix that checks notice selection, driver loading, control behavior, and result provenance for every case, including the default unlisted path.
8. `we:src/cases/accordion/01-standard.html:27` — Add a browser test with JavaScript disabled that asserts three sections, opens each section, verifies all others are closed, and closes the active section.
9. `we:src/_layouts/case.njk:11` — Add a deterministic generated-page check asserting the notice for each inert case, its absence for the two working cases, and the expected driver presence or native interaction classification.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8025@846dd33f8885c29b48b4e920c41a55f73342f5df

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
