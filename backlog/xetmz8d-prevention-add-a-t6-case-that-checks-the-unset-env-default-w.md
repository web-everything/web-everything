---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.eleventy.js", "we:./__tests__/.eleventy.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add a T6 case that checks the unset-env default without running the real build, for example by exposing th… (from frontier-ui/frontierui#60 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.eleventy.js:16` — Add a T6 case that checks the unset-env default without running the real build, for example by exposing the default path as a constant and asserting that it resolves to we:scripts/build-site.mjs and exports buildSiteAssets. As a class rule, any env-override seam needs one test with the override unset.
2. `we:.eleventy.js:16` — Two guards: (a) a check:standards rule that flags `import(process.env.*)` and other env-supplied module specifiers in build or runtime config (we:.eleventy.js, vite configs, scripts/*.mjs); (b) a T6 case that leaves `FUI_SITE_ASSETS_MODULE` unset and asserts the resolved specifier is `we:./scripts/build-site.mjs`, or else removes the override and stubs the import with vi.mock.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#60@819e1b24bdbd0f7847460abd888176a9e94bfa01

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
