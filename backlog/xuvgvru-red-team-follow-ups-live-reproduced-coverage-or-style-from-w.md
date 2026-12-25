---
kind: story
size: 2
status: open
scope: ["we:tests/a11y/sitemap-routes.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8020 (head 3256f3afa)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8020 (reviewed head `3256f3afad820ebf9c75db9070d2d8bb7b22a159`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tests/a11y/sitemap-routes.ts:183` — (failing-input, degraded) Malformed sitemap entries can still silently shrink the sweep.
   - Scenario: Supply a successful response containing &lt;urlset&gt;&lt;url&gt;&lt;loc&gt;https://example.test/&lt;/loc&gt;&lt;/url&gt;&lt;url&gt;&lt;loc&gt;https://example.test/new-surface/&lt;/lo&gt;&lt;/url&gt;&lt;/urlset&gt;. fetchSitemapPaths returns only ['/'], and gatedRoutes returns the 34 enforced routes without throwing, silently omitting /new-surface/. The malformed sitemap should fail loudly instead.
   - Class: live-reproduced (basis: Imported the checked-out helper with execFileSync stubbed to return the exact response. Assertions confirmed no exception and omission of /new-surface/. Python's XML parser independently rejected the mismatched closing tag.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:tests/a11y/sitemap-routes.ts:183` — (edge-case, degraded) A valid trailing XML comment makes both suites fail during collection.
   - Scenario: Supply &lt;urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"&gt;&lt;url&gt;&lt;loc&gt;https://example.test/new-surface/&lt;/loc&gt;&lt;/url&gt;&lt;/urlset&gt;&lt;!-- generated sitemap --&gt;. fetchSitemapPaths throws 'empty, not a sitemap or cut off' because the response does not end with &lt;/urlset&gt;. This valid XML should yield ['/new-surface/']; instead, gatedRoutes propagates the exception and prevents test collection.
   - Class: live-reproduced (basis: Reproduced against the checked-out helper by stubbing the successful transport response. The identical sitemap without the trailing comment succeeded, and Python's XML parser accepted the version with the comment.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
