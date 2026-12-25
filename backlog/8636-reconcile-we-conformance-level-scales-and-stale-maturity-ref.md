---
bornAs: xcfikoo
kind: story
size: 2
parent: "8631"
status: resolved
dateOpened: "2026-11-21"
dateResolved: "2026-12-25"
graduatedTo: none
tags: []
---

# Reconcile WE conformance level scales and stale maturity references

Document separate readout, product and assertion level axes, distinguish them from maturity, and repair the stale implementation-evidence reference in the format design.

## Design

Placement: WE. Source: `everstandards-format-2026-11-20` (handoff designs), “How WE writes standards today”, “Ship modules” and the stale :155 citation identified in D9-xjeammk.

Explain in plain words that **L1 readout / L2 planner / L3 placer describe product capabilities**, while Draft/Candidate/Stable describe maturity evidence. They are separate axes. Also keep WE's capability-manifest **L0–L2** (`CONFORMANCE_LEVELS` in `we:capability-manifest/provider.ts`) apart from the webcases assertion tiers **L1–L3** (`CONFORMANCE_TIERS` in `we:webcases/requirementValidator.ts`): D9 maps the former to profile levels and the latter to vector levels, not one merged table.

The text stands in one place, `we:src/project-lifecycle.njk`, section "What a level number (L0, L1, …) means": one lookup table and three short paragraphs. The conformance page, the validation conformance model and the block standard link to it.

Repair the stale implementation-evidence reference: it stood twice in `we:docs/agent/block-standard.md` (line 155 of the checker), not in the format design. The rule is a **blocks-only warning** in `we:scripts/check-standards.mjs`, section "Spec ↔ implementation"; active entries outside blocks need not name an implementation, and one implementedBy string cannot prove two independent implementations.

Checked on 2026-12-24 at main 95a64d7d07:

- The product levels are not in the code or the site, only in open cards (#8630 and this one). The text gives them one sentence: proposed, not decided.
- The meaning of webcases L1, L2 and L3 is not written down in the validator. The text says so, and gives the purpose that `we:conformance-vectors/schema.ts` states.
- More places write steps as L plus a number than this card named: Web Charts (L1 to L3), Web Process (L0 to L5) and Web Isolation (L2 and L3). The table has a row for each.
- Project status is not checked against a list, and no check compares it with evidence.

## Acceptance

A1 and A2 were changed on 2026-12-24 after review. They asked for a separate table per scale, product levels included, and a proof vector per row. One lookup answers the reader sooner, the product levels are not in use, and no scale is mapped onto another, so there is no mapping to prove.

- [A1] Documentation review shows one lookup table with a row per place where a level number or a maturity stage is used, and one sentence that calls the product levels proposed. Nothing equates L1 with L1 or active with Stable.
- [A2] Each row links to the page that owns the scale, or to the stages on the same page; any vocabulary merge is explicitly proposed rather than silently assumed.
- [A3] Verify the active/implementedBy rule in the current tree, correct the stale citation and describe warning scope accurately. Changes to the read-only design belong to a separately authorized follow-up, not this filing.

## Non-goals

Changing standard requirements, silently renumbering conformance levels or counting status strings as implementation proof.

## Trust boundary and threat model

Historical line references are leads, not proof. Pin the inspected revision; a missing rule or evidence leaves the mapping unproven rather than guessed.

Source and proposed artifact filenames (handoff references are by name only):

```text
D9-xjeammk.md
everstandards-format-2026-11-20.md
```

## Built (checked 2026-12-25)

https://github.com/web-everything/web-everything/pull/7971 (commit 0468e7dc). A1/A2: one table with a linked row per scale and product levels called proposed, we:src/project-lifecycle.njk:72-99; linked from we:src/conformance.njk:18 and we:src/_includes/project-webvalidation.njk:42. A3: we:docs/agent/block-standard.md:115 names the real check and says it warns for blocks only. Text only; check:standards passed. Card still says open.
