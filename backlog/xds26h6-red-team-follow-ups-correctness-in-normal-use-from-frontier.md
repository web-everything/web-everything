---
kind: story
size: 2
status: open
scope: ["we:scripts/build-site-demos.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from frontier-ui/frontierui#69 (head 48133a3ff)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#69 (reviewed head `48133a3ff49c304c7909d452c2b4d8f5c75a6684`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/build-site-demos.mjs:224` — (failing-input, degraded) Published SPA source viewers request an omitted TSX file
   - Scenario: After building with workspace dependencies prepared, serve _site and open we:/demos/declarative-spa-jsx.html. Its default TSX source panel fetches we:/demos/declarative-spa-jsx.tsx, but publication copies only bundle outputs and never emits that raw source file. The panel displays the server's missing-file response instead of source. The JSX controls in the plugged and unplugged SPA demos request the same missing file. Publication should include the source or rewrite these fetches to an emitted source asset.
   - Class: correctness-in-normal-use (basis: The three existing demos explicitly fetch this literal URL. Vite bundles the TSX module without copying its source, and the added runtime-dependency plugin emits only the embed module and service worker. No public-directory or Eleventy copy supplies the TSX file.)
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
