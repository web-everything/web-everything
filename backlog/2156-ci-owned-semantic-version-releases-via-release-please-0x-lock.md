---
kind: task
status: open
relatedTo: ["877", "907", "2138", "2152", "2154"]
humanGate: { kind: deploy, what: "release-please only makes the release request (PR #8288). All remaining residuals are owner-gated, not agent-executable: publishing a first version, which is a new one and never 0.1.0, by the four steps at the top of we:.github/workflows/release-please.yml (tracked in #2157), and the 1.0 graduation owner-go (flip the pre-major flags)." }
dateOpened: "2026-07-02"
tags: [npm, publishing, ci, release-please, versioning, pr-flow]
scope:
  - we:release-please-config.json
  - we:.release-please-manifest.json
  - we:.github/workflows/release-please.yml
  - we:.github/workflows/publish-contracts.yml
  - we:contracts/package.json
---

# CI-owned semantic-version releases via release-please (0.x-locked, no auto-major)

The merge-PR flow owns versioning, not a human running `npm version` + pushing a tag. Wired **release-please**
(manifest-driven, `googleapis/release-please-action@v4`) so every push to `main` maintains a Release PR that
accumulates the pending bump + CHANGELOG from Conventional Commits. Merging it only sets the version: it makes
no tag and no GitHub release, and publishes nothing.

## The publish flow (PR #8288)

1. The release request is merged.
2. An admin makes the GitHub release `contracts-v<version>`, with its tag, on that merge commit.
3. The label on the merged request is changed from `autorelease: pending` to `autorelease: tagged`. Until then
   release-please makes no further release request.
4. A person starts `we:.github/workflows/publish-contracts.yml` on the tag `contracts-v<version>`, with dry-run
   off. That workflow alone packs and publishes.

The full text is at the top of `we:.github/workflows/release-please.yml`.

## Wired (2026-07-02, publish parts changed by PR #8288)

- `we:release-please-config.json` — `bump-minor-pre-major: true` + `bump-patch-for-minor-pre-major: true`
  (the **0.x lock** — breaking → minor, feature → patch, nothing auto-crosses to 1.0.0, per owner). Package
  `contracts`, `release-type: node`, `include-component-in-tag` → `contracts-v<version>` tags.
- `we:.release-please-manifest.json` — `contracts: 0.1.0` (began at `0.0.0`). Nothing is on npm, and `0.1.0`
  must not be published (see #907); release-please sets the next version.
- `we:.github/workflows/release-please.yml` — the action, with `skip-github-release: true`; it has no publish job.
- `we:.github/workflows/publish-contracts.yml` — the only workflow that publishes (public + provenance).
- Fixed `we:contracts/package.json` `repository.url` → `chalbert/web-everything` (provenance rejects a
  repo-URL mismatch against the building repo).
- **Repo setting (one-time, per repo):** enabled *Allow GitHub Actions to create and approve pull requests*
  (`can_approve_pull_request_reviews: true` via `gh api -X PUT /repos/chalbert/web-everything/actions/permissions/workflow`).
  Without it release-please fails with "GitHub Actions is not permitted to create or approve pull requests"
  even though the workflow grants `pull-requests: write` — the repo-level toggle overrides. **FUI and Plateau
  will need the same toggle** when they adopt release-please.
- Verified end-to-end (2026-07-02): push → release-please opened Release PR #2 "release contracts 0.1.0"
  (0.x lock honored). That was the flow before PR #8288; the tag `contracts-v0.1.0` it left isn't used.

## Residuals

- **First release:** a new version, never `0.1.0`, by the four steps above.
- **1.0 graduation is manual** — never without explicit owner go, and not until go-public. Flip the
  pre-major flags off at that point.
- **Multi-package:** a second package (`@webeverything/*` sibling) needs its own way through the publish flow;
  the current workflow handles `contracts` alone.
- **PR-flow coupling:** the release request lands by the branch-protection / PR-merge flow (#2138/#2152).
  release-please does not push to protected `main`, so it composes.
- **OIDC:** dropping `NPM_TOKEN` for trusted publishing is optional later hardening (#2154).

## First release lagging — tracked in #2157

0.1.0 was tagged (Release PR #2 merged) but **npm publish never ran**: the publish job's whole-repo
`check:standards` was red from unrelated backlog debt on `main`. Owner kept the gate as-is (2026-07-02), so
publishing is blocked until `main` is reliably green via the PR-lane merge flow (#2138/#2152). Full state +
recovery steps (incl. the auto-lock-on-merge race) live in #2157.
