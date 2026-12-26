---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8104 (head 9794ca029)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8104 (reviewed head `9794ca02932428fe2738f1d0f169ecc56d56ae9b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/router-example/route-view.mjs:17` — (edge-case, degraded) Editing a template in place still consumes data prefetched for its old content.
   - Scenario: Prefetch a route, change its existing template with template.innerHTML, then navigate there within 30 seconds. isFor checks template node identity, so the new content receives the old prefetched data without rerunning the loader. The newly documented rule requires discarding the result when the route's content changes.
   - Class: correctness-in-normal-use (basis: A direct probe of the exported RouteViewElement with minimal DOM/navigation stand-ins observed one loader call and new content paired with old data after an in-place edit. Replacing the template node instead produced two loader calls and fresh data. Ordinary innerHTML edits preserve the node identity used by isFor.)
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
