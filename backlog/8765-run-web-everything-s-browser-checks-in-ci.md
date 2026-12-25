---
bornAs: xq8f6bo
kind: story
size: 3
status: open
blockedBy: ["3122", "2379"]
scope: ["we:.github/workflows/ci.yml", "we:tests/smoke/catalog-tile-integrity.spec.ts", "we:blocks/__tests__/e2e/on-event.spec.ts", "we:blocks/__tests__/e2e/router-demo.spec.ts", "we:blocks/__tests__/e2e/router-empty-clone.spec.ts", "we:blocks/__tests__/e2e/text-interpolation.spec.ts", "we:blocks/__tests__/e2e/source-toggle.spec.ts", "we:tests/smoke/source-toggle.spec.ts"]
dateOpened: "2026-12-25"
tags: []
---


# Run web-everything's browser checks in CI

Kind: story, size 3. For January. Merge-path file (`we:.github/workflows/ci.yml`), so it takes the deep path. Carries Delivery commitment C-781 (2027-01-08).

## Why
No CI job runs `we:tests/a11y`, `we:tests/smoke` or `we:blocks/__tests__/e2e`. An accessibility error on the docs site, or a page that breaks, is only found when somebody runs them by hand. Today an accessibility error fails only on the routes listed as enforced; elsewhere it is a warning. Cards 3122 and 2379 make it a failure on every page, so this job waits for both.

## What
1. One job that builds the site, serves Frontier UI's parts beside it, and runs `we:tests/a11y` and `we:tests/smoke` in Chromium. It uses one fixed commit of Frontier UI, as Frontier UI does with web-everything.
2. First: `we:tests/smoke/catalog-tile-integrity.spec.ts:26` has port 8080 written into it (six tests). Take the address from the Playwright settings.
3. `we:blocks/__tests__/e2e` can go:
   - `we:on-event.spec.ts`: the same file is in Frontier UI, whose CI runs it.
   - `we:router-demo.spec.ts`: Frontier UI's copy has every test of it and many more, and its CI runs it.
   - `we:router-empty-clone.spec.ts`, `we:text-interpolation.spec.ts`: they test Frontier UI's code on pages that it has too. Both pass there and come with its next pull request. Delete them here after that.
   - `we:source-toggle.spec.ts`: switched off today, because it needs the built site. This job has one, so it moves to `we:tests/smoke` and is switched on. Its expected text names the old `template is="for-each"` form; check it against the page.

## Cost
Measured on Mesa-01 on 2026-12-25: site build and all 96 checks took about 3 minutes. GitHub's own machines are slower; expect 5 to 8 minutes per run. The repository is public, so the minutes are free. The price is the wait: run it beside the other jobs, and only when the site, its data or these tests change.

## Done when
- A pull request with a planted accessibility error on one page turns red, and is green again without it.
- A pull request that touches only the backlog doesn't start the job.
- `we:blocks/__tests__/e2e` is gone, and the source toggle has a test that runs.

## Edge cases this change must handle

1. **Untrusted text**: n/a: fixed test pages.
2. **Truncated reads**: n/a: none.
3. **Shared state files**: n/a: none.
4. **Fail closed**: a job that cannot build or serve the site fails.
5. **Identity scoping**: n/a: none.
6. **State over time**: Frontier UI is used at one fixed commit.
7. **Who wrote it**: n/a: none.
