---
kind: story
size: 3
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:tests/a11y/__tests__/sitemap-routes.test.ts", "we:tests/a11y/__tests__/sitemap-routes.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a required regression test comparing the requested address with a final address differing onl… (from web-everything/web-everything#8042 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8042's review (reviewed head `6ea33078b05f00f5f2941a1ae7de328a162e83d7`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:tests/a11y/sitemap-routes.ts:265` — Add a required regression test comparing the requested address with a final address differing only in its query string.
2. `we:tests/a11y/__tests__/sitemap-routes.test.ts:127` — Add a required parameterized test independently omitting status and final URL without using the defaulting helper.
3. `we:tests/a11y/sitemap-routes.ts:141` — Add the unsupported-field case to the required malformed-entry test table, with an otherwise valid entry so rejection depends on the allowlist.
4. `we:tests/a11y/sitemap-routes.ts:264` — Also compare page.url() with the route after load in both specs, and add a browser test that serves a meta-refresh stub and expects routeAnswerProblem to refuse it.
5. `we:tests/a11y/sitemap-routes.ts:142` — Add a row to the 'fails, with the place, on %s' table for an entry with an unknown field, for example &lt;url&gt;&lt;loc&gt;...&lt;/loc&gt;&lt;foo&gt;x&lt;/foo&gt;&lt;/url&gt;, expecting 'has a broken entry (entry 2,'. A mutation-test run over the reader would catch this class.
6. `we:tests/a11y/__tests__/sitemap-routes.test.ts:127` — Add a direct assertion without the helper: routeAnswerProblem('/mission/', 200, undefined, site) must contain 'gives no answer'. A mutation-test run over this file would catch the class.
7. `we:tests/a11y/sitemap-routes.ts:263` — Extend the named redirect test with a same-origin, same-path destination carrying a different query string and require rejection.
8. `we:tests/a11y/sitemap-routes.ts:142` — Add table-driven rejection tests for unknown fields and mismatched or missing closing tags for each supported metadata field.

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
