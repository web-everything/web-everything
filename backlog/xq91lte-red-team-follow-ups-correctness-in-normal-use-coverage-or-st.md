---
kind: story
size: 2
status: open
scope: ["we:src/_layouts/case.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#7992 (head 87e1826e8)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7992 (reviewed head `87e1826e8ebfcdaa2936e63cf172df01836d8cd5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_layouts/case.njk:10` — (edge-case, degraded) The raw substring check misidentifies whether a case has a main heading.
   - Scenario: Content '&lt;!-- &lt;h1&gt;Example&lt;/h1&gt; --&gt;&lt;p&gt;Actual case&lt;/p&gt;' suppresses the fallback despite containing no rendered heading. Conversely, valid content '&lt;H1&gt;Case title&lt;/H1&gt;' receives an additional heading because the check is case-sensitive. The former should receive a fallback; the latter should retain only its existing heading.
   - Class: correctness-in-normal-use (basis: Branch probes and HTML parsing confirmed zero headings for the comment input and two for the uppercase input. These are valid HTML authoring inputs; full Eleventy rendering was unavailable because dependencies are absent.)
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
