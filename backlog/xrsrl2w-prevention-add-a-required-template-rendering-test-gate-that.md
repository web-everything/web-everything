---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_layouts/case.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a required template-rendering test gate that asserts actual heading elements and their text f… (from web-everything/web-everything#7992 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_layouts/case.njk:8` — Add a required template-rendering test gate that asserts actual heading elements and their text for titled, untitled, existing-heading, and comment-only heading fixtures.
2. `we:src/_layouts/case.njk:10` — Add a vitest case that renders we:src/_layouts/case.njk with nunjucks (autoescape on) over we:src/_data/cases.js. It should assert exactly one h1 per HTML case, the title as its text, the fallback when no title exists, and that a title containing <script> is escaped. For the wider class, add a check:standards rule that flags `| safe` on a variable captured by a set block in src/_layouts unless a render test covers it.
3. `we:src/_layouts/case.njk:10` — Add a rendered-layout fixture test covering the three heading-selection paths and run it as a required CI check.
4. `we:src/_layouts/case.njk:10` — Add deterministic rendering tests covering absent and existing headings, matching titles, and missing titles, and run them in CI.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7992@87e1826e8ebfcdaa2936e63cf172df01836d8cd5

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
