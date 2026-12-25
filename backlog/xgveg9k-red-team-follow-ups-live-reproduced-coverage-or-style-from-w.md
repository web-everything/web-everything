---
kind: story
size: 2
status: open
scope: ["we:tests/a11y/sitemap-routes.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8042 (head 6ea33078b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8042 (reviewed head `6ea33078b05f00f5f2941a1ae7de328a162e83d7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tests/a11y/sitemap-routes.ts:265` — (edge-case, degraded) Query-only redirects bypass the new redirect check
   - Scenario: If /mission/ redirects to /mission/?fallback=1 and that target answers 200, routeAnswerProblem('/mission/', 200, 'http://localhost:8080/mission/?fallback=1', 'http://localhost:8080') returns null. Both gates therefore accept a different query-selected page. The comparison should include the query string and reject this changed address.
   - Class: live-reproduced (basis: Directly imported the checked-out helper and asserted its null result for the exact input. Same-page and different-path controls passed. Full HTTP/browser reproduction was blocked by sandbox permissions.)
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
