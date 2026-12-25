---
bornAs: xnulgp5
kind: story
size: 2
parent: "8631"
status: open
dateOpened: "2026-11-21"
tags: []
---

# Map WE maturity levels to everstandards maturity

Define evidence-backed exports from WE status to everstandards maturity.

## Design

The mapping stands on one page, `we:src/project-lifecycle.njk`, section "Which stage a status can reach".

**Overruled:** the correspondence first proposed in `everstandards-format-2026-11-20` (handoff designs), "experimental ≈ Candidate, active ≈ Stable". D9 (#8631), ratified on 2026-11-21, decides that a stage above Draft comes only from test evidence, that Draft needs a valid record, and that a status may hold a stage back, never push it up. So experimental reaches Draft at most, and active alone proves no more than Draft. Concept entries are not exported. D6 (#8623), ratified the same day, sets what Stable needs and when two implementations are independent.

Checked on 2026-12-25 at main 1d704971be: no code exports a stage yet. D9's prep found experimental has no vector requirement and active can lack implementation evidence. Define evidence-backed ceilings and explicit downgrade/no-stage cases; missing evidence must export no stage (for Draft, the evidence is the valid record). Stable still requires two independent implementations passing a pinned suite.

## Acceptance

- [A1] Documentation-only mapping review: every WE status has a target/ceiling, required evidence and missing-evidence outcome, with examples for experimental without vectors, active without an implementation and two independently passing implementations.
- [A2] State where the overruled correspondence differs from evidence-derived export; update the design and WE mapping documentation in the later implementation task, without changing WE source statuses automatically.
- [A3] Run scoped card lint and any affected mapping proof vectors when this follow-up is implemented; no runtime test is needed for filing it.

## Non-goals

Renaming WE statuses, granting Stable from a label, changing maturity policy or touching the handoff design in this filing task.

## Trust boundary and threat model

Status labels and implementation declarations are claims. Only attributed pinned conformance results can support a stage above Draft. Draft is a check of form: it needs a valid record and claims nothing about behaviour. Absence never defaults to a stage.

Source and proposed artifact filenames (handoff references are by name only):

```text
everstandards-format-2026-11-20.md
```

## Ready to start (2026-12-25)

- Gets: a reader can see what evidence a WE status needs before it counts as Draft, Candidate or Stable.
- Files: a WE documentation page (the card does not name it; we:src/project-lifecycle.njk holds the related level table)
- Test: documentation review against acceptance A1 (three worked examples) and A2; the card's scoped lint and any mapping proof vectors.
- Waits for: nothing; the operator has ruled on 8631 and 8623.
