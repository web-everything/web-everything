---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8108 (head 38c9ce020)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8108 (reviewed head `38c9ce020b1e9311121a98c196ce75cbf5d9a5aa`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/router-example/route-view.mjs:380` — (edge-case, degraded) The focus ownership check misses routers registered under different element names.
   - Scenario: Register a RouteViewElement subclass as side-view with scroll="manual" beside route-view. Navigate to /next#part, where the main router draws #part before the slower sidebar finishes. In the sidebar, named.closest('side-view') returns null because #part belongs to route-view. The sidebar consequently focuses its own heading, stealing keyboard focus. It should preserve focus at the main router's fragment.
   - Class: correctness-in-normal-use (basis: The example supports router subclasses under other element names. A read-only Node probe executing the actual module with DOM stubs recorded the sidebar heading's focus call despite #part belonging to the main router. Browser execution was unavailable because Playwright dependencies are absent.)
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
