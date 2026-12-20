---
kind: story
size: 2
status: open
scope: ["we:scripts/build-site-demos.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from frontier-ui/frontierui#69 (head 8377bcb8f)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#69 (reviewed head `8377bcb8fea707992d316abad612cdb831215235`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/build-site-demos.mjs:25` — (failing-input, degraded) Newly published source viewers request an unpublished TSX file
   - Scenario: Publish the generated _site directory and open we:/demos/declarative-spa-jsx.html. Its source viewer fetches we:/demos/declarative-spa-jsx.tsx, but the build emits compiled JavaScript and never copies that source file. The request returns 404, leaving the viewer showing an error response or Loading instead of JSX. The newly included unplugged demo has the same failure when selecting JSX.
   - Class: correctness-in-normal-use (basis: The existing viewer explicitly fetches the raw TSX URL. The runtime dependency plugin emits only the embed module and service worker; Eleventy copies only src/css and src/assets. Nothing in the publication pipeline emits the requested TSX source. This finding is based on source inspection, without a browser reproduction.)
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
