---
kind: story
size: 2
status: open
scope: ["we:tests/a11y/sitemap-routes.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8042 (head c69886ba2)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8042 (reviewed head `c69886ba22ae66673cda1b24c28eab5004beb2f2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tests/a11y/sitemap-routes.ts:182` — (failing-input, degraded) The strict parser accepts non-web addresses and checks a substituted local page.
   - Scenario: Input &lt;urlset&gt;&lt;url&gt;&lt;loc&gt;file:///mission/&lt;/loc&gt;&lt;/url&gt;&lt;/urlset&gt; returns /mission/ instead of throwing. The gate consequently checks http://site.test/mission/ and accepts its successful response, masking the invalid sitemap address. Validate the address scheme before discarding the origin so this unexpected entry stops the run.
   - Class: live-reproduced (basis: Executed the checked-out parseSitemap directly and observed /mission/. Passing that result through navigateGatedRoute with a stubbed successful page recorded navigation to http://site.test/mission/ and returned null. The parser acceptance was reproduced directly; browser behavior was not tested.)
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
