---
kind: task
status: open
blockedBy: ["907"]
relatedTo: ["877", "907"]
dateOpened: "2026-07-02"
tags: [npm, publishing, oidc, security, ci]
---

# Cut @webeverything/contracts publishing over to OIDC trusted publishing (drop the long-lived NPM_TOKEN)

**Do not publish 0.1.0 (2026-12-25).** The tagged 0.1.0 of `@webeverything/contracts` must not be published: packed locally, 34 of its 35 code entries point to files outside the package, so nobody could use them, and npm keeps a version for good. First comes the plan row WE-CONTRACTS-PACKAGE, then the operator's yes or no once a release is planned.

The first publish (#907) is bootstrapped with a long-lived npm **automation token** stored as the
`NPM_TOKEN` GitHub Actions secret. That's the right way to get the package onto the registry the first
time, but it leaves a durable credential sitting in GitHub — something to leak, rotate, and scope. Once
`@webeverything/contracts` exists on the registry, cut publishing over to **OIDC trusted publishing** so
CI mints a short-lived, per-run credential from GitHub's OIDC identity instead — no stored token at all.

**Pure security hardening, not a blocker** — #907 already publishes **public with `--provenance`** using the
token (`we:.github/workflows/publish-contracts.yml`, #877), so provenance is live and nothing here gates a
release. This item only removes the long-lived credential. **Sequenced after #907**: npm trusted publishing
requires the package to already exist before a trusted publisher can be configured, so the first release
goes out on the automation token first.

**How publishing runs now (PR #8288):** only `we:.github/workflows/publish-contracts.yml` publishes. A person
starts it on the tag `contracts-v<version>` of a published release, by the four steps at the top of
`we:.github/workflows/release-please.yml`; a dry run is the default, and a pushed tag starts nothing. It uses the
stored token unless the repository variable `NPM_TRUSTED_PUBLISHING` is `true`; then it uses trusted publishing
and gives the publish step no stored token. If npm refuses, the publish fails and nothing else is tried.

## Human-gate (kind: setup) — npm package Settings

The cutover's key step is a dashboard action only the npm org owner can do:

- On npmjs.com → `@webeverything/contracts` → **Settings → Trusted Publisher**, register the publisher as
  repo `web-everything/web-everything` + workflow file `we:.github/workflows/publish-contracts.yml`.

## Agent-doable follow-up (once the trusted publisher is registered)

- Set the repository variable `NPM_TRUSTED_PUBLISHING` to `true`, only after npm has been told to trust the
  workflow file. Then a dry run on a release tag: the log line `oidc Successfully retrieved and set token`
  says npm trusts the file. (`id-token: write` is already on the publish job.)
- Remove the `NODE_AUTH_TOKEN` / `secrets.NPM_TOKEN` wiring from `we:.github/workflows/publish-contracts.yml`.
- Delete the `NPM_TOKEN` GitHub Actions secret (`gh secret delete NPM_TOKEN --repo web-everything/web-everything`)
  and revoke the automation token on npm.
- Verify that the next release, started by a person on its tag, publishes cleanly with no token in scope.

Gate clears when a release is published via OIDC with `NPM_TOKEN` fully removed from the repo and revoked on npm.

Update 2026-12-25: npm's date for tokens is now 2027-02-28.
