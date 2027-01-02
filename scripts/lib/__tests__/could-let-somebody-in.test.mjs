// @vitest-environment node
// @repo-scanning-test scope=full: follows imports from file to file (see scripts/lib/repo-scan-tests.mjs)
import { describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesSome } from '../audit-path.mjs';
import { GUARD_FLOOR } from '../protected-path-floor.mjs';
import { RED_TEAM_PROBE_DEFAULTS } from '../red-team-gate.mjs';
import { SAFE_DIRECTION } from '../settings-safe-direction.mjs';
import { ACCESS_WORDS, NOT_A_WAY_IN, WAYS_IN, WAY_IDS, WAY_IN_PATHS, couldLetSomebodyIn, waysIn } from '../could-let-somebody-in.mjs';
import { redTeamBrokePr, redTeamNoWayIn, redTeamPathsNoWayIn } from '../review-red-team-policy.mjs';
import * as redTeamShared from '../red-team-shared.mjs';

const WE = 'web-everything/web-everything';
const ask = (repo, ...paths) => couldLetSomebodyIn({ repo, paths, complete: true });
// One real-looking path for a glob: `**` becomes two folders deep, `*` a letter, a trailing `/` gets a file.
const sample = glob => `${glob.replace(/\*\*/g, 'a/b').replace(/\*/g, 'c')}${glob.endsWith('/') ? 'file.mjs' : ''}`;

describe('could a fault here let somebody in', () => {
  it('the Plateau queue view retains the pass as an access gate independently of deploy coverage', () => {
    expect(ask('plateauapp/plateau-app', 'src/backlog-view/queue-view.ts')).toEqual({
      answer: true, reason: 'sign-in and access: src/backlog-view/queue-view.ts',
    });
  });

  // Reported Plateau production Vite inputs, plus a representative explorer-runs path
  // to pin that existing directory row. Keep these independent of WAY_IN_PATHS.
  it.each([
    ...['src/backlog-view/board-seed.ts', 'src/backlog-view/overlay.ts',
      'src/backlog-view/preview-runtime/registry.ts', 'src/backlog-view/webcases-resolver.ts',
      'src/backlog-view/webcases-review.ts', 'src/backlog-view/webcases-reviews-ledger.ts',
      'src/backlog-view/parse.ts', 'src/backlog-view/decision-forks.ts',
      'src/backlog-view/card-taxonomy.webcases.ts', 'tests/fixtures/board-seeds.ts',
      'packages/saas/src/web-docs/seed.ts', 'src/explorer-runs/index.ts']
      .map(path => ['plateauapp/plateau-app', path]),
    ['frontier-ui/frontierui', 'tools/intent-resolver/vite-plugin.ts'],
    ['frontier-ui/frontierui', 'tools/intent-resolver/catalog.ts'],
    [WE, 'webtraits/intentProfileResolver.ts'],
  ])('Plateau deploy build input retains the red team: %s %s', (repo, path) => {
    expect(ask(repo, path)).toMatchObject({ answer: true });
    expect(redTeamPathsNoWayIn({ repo, read: {
      repo, degraded: false, hasReferralRecord: false, hadSecurityFinding: false, diffScored: true,
      netBasis: { rev: 'a'.repeat(40), scored: true }, netChangedFiles: [path], netRenameSources: [],
    } })).toBe(false);
  });

  it.each(Object.entries(WAY_IN_PATHS).flatMap(([repo, ways]) => Object.entries(ways).map(([way, globs]) => [repo, way, globs])))(
    'every list entry of %s (%s) answers yes', (repo, _way, globs) => {
      for (const glob of globs) expect(ask(repo, sample(glob)), glob).toMatchObject({ answer: true });
    });

  it('every repository is grouped by the same five ways in, none empty', () => {
    expect(WAYS_IN).toEqual(['sign-in and access', 'reachable from outside', 'keys and secrets', 'who may approve or merge', 'guards on these']);
    for (const ways of Object.values(WAY_IN_PATHS)) {
      expect(Object.keys(ways)).toEqual(WAYS_IN);
      for (const globs of Object.values(ways)) expect(globs.length).toBeGreaterThan(0);
    }
  });

  it('a change to the list, the function, its setting or the rule that reads them is always strict', () => {
    const own = ['scripts/lib/could-let-somebody-in.mjs', 'scripts/lib/__tests__/could-let-somebody-in.test.mjs', 'scripts/settings/red-team.json',
      'scripts/lib/red-team-gate.mjs', 'scripts/lib/review-red-team-policy.mjs', 'scripts/lib/review-red-team-history.mjs', 'scripts/lib/settings-safe-direction.mjs'];
    for (const path of own) {
      expect(ask(WE, 'blocks/a.ts', path)).toMatchObject({ answer: true });
      // Named in their own group too, so no exception inside scripts/ can ever let them out.
      expect(matchesSome(path, WAY_IN_PATHS[WE]['guards on these']), path).toBe(true);
    }
  });

  it.each([
    [WE, 'blocks/button/button.ts'], [WE, 'src/css/card.css'], [WE, 'src/_data/blocks/button.json'], [WE, 'scripts/golden-corpus/cli.mjs'],
    ['plateauapp/plateau-app', 'src/plateau/views/board.ts'], ['plateauapp/plateau-app', 'src/styles/main.css'],
    ['frontier-ui/frontierui', 'blocks/tooltip/Tooltip.ts'], ['longshoreai/longshore', 'docs/modules/operator-feed.md'],
  ])('a plain change answers no: %s %s', (repo, path) => {
    expect(ask(repo, path)).toMatchObject({ answer: false });
  });

  const KNOWN = [
    [WE, 'scripts/lib/could-let-somebody-in.mjs'], [WE, 'scripts/settings/red-team.json'], [WE, 'scripts/lib/review-red-team-policy.mjs'],
    [WE, 'scripts/golden-corpus/secret-map.mjs'], // an exception of one row never beats another row
    [WE, 'scripts/gen-wrapper/genWrapper.mjs'], // it turns manifest text into code
    // Loaded by check-standards in the job that packs the npm package, by the operations or by the health service.
    [WE, 'scripts/gen-inventory.mjs'], [WE, 'scripts/check-memory.mjs'], [WE, 'scripts/gen-decision-docket.mjs'], [WE, 'scripts/operations/pr-size.mjs'],
    [WE, 'scripts/operations/perf-snapshot-io.mjs'], [WE, 'scripts/operations/capacity-calendar.mjs'], [WE, 'scripts/operations/gap-sweep-status.mjs'],
    [WE, 'scripts/gap-sweep-status.mjs'], [WE, 'scripts/conveyor/health-smells/index.mjs'],
    [WE, 'worker.js'], [WE, 'Scripts/Guard-Bash.mjs'], [WE, 'scripts/some-new-tool.mjs'], [WE, '.github/workflows/ci.yml'],
    ['plateauapp/plateau-app', 'tools/live-adapters/private.mjs'], ['plateauapp/plateau-app', 'src/sign-in-gate.test.ts'],
    [WE, 'eleventy/filters.cjs'], [WE, 'src/_data/blocks.js'], [WE, 'scripts/golden-corpus/hook-guard-bash/cases.json'], [WE, '.gitmodules'],
    ['plateauapp/plateau-app', 'src/telemetry/telemetry-api.ts'], ['plateauapp/plateau-app', 'src/graduation/graduation-read.ts'],
    ['plateauapp/plateau-app', 'src/backlog-view/loader.ts'], ['plateauapp/plateau-app', 'src/backlog-view/queue-read.ts'],
    ['plateauapp/plateau-app', 'src/plateau/data/stored-keys.ts'], ['plateauapp/plateau-app', 'src/plateau/data/live.ts'],
    ['plateauapp/plateau-app', 'mocks/api/me/GET.json'], ['frontier-ui/frontierui', 'tools/component-render/render.mjs'],
    ['longshoreai/longshore', 'packages/repo-test/already-tested.mjs'],
    ...['hold-reasons/src/index.mjs', 'work-place/src/shape.mjs', 'event-log-file/src/lock.mjs', 'sim/src/validation.mjs', 'run-routing/src/index.mjs',
      'disk-keeper/src/index.mjs', 'review-policy/src/sensitive-shape.mjs', 'a-new-package/src/index.mjs', 'operator-feed/src/index.mjs', 'operator-feed/src/screen.mjs']
      .map(path => ['longshoreai/longshore', `packages/${path}`]), ['longshoreai/longshore', 'contracts/hold.json'],
    ['longshoreai/longshore', 'packages/drain/src/index.mjs'], ['frontier-ui/frontierui', 'packages/vite-plugin/package.json'],
    // From one sweep over every file of three repositories: what runs in a build beside a token, and what holds or calls a check of markup, links or keys.
    ...['src/_includes/card.njk', 'src/_includes/block-descriptions/router-example/route-view.mjs', 'src/_layouts/base.txt', 'src/index.html', 'src/posts/first.md', '.gitattributes'].map(path => [WE, path]),
    ...['src/plateau/types/platform-settings/decide.mjs', 'src/plateau/types/brief/report-format.mjs', 'src/plateau/data/dom.ts', 'src/plateau/data/text-only.test.ts',
      'src/plateau/feed/feed.ts', 'src/explorer-history/view.ts'].map(path => ['plateauapp/plateau-app', path]),
    ...['blocks/rich-text-editor/engine.ts', 'packages/rich-text-editor-slate/serialize.ts', 'packages/jsx-runtime/renderToString.ts', 'plugs/webexpressions/CustomTextNodeRegistry.ts',
      'blocks/router/RouteLinkBehavior.ts', 'blocks/state-view/StateView.ts', 'blocks/app-shell/AppShell.ts', 'blocks/button/Button.ts', 'blocks/button/ButtonHostElement.ts',
      'blocks/disclosure-nav/DisclosureNav.ts', 'blocks/sectioned-nav/SectionedNav.ts', 'blocks/detail-panel/DetailPanelElement.ts', 'blocks/record-lanes/RecordLanesElement.ts',
      'blocks/record-list/RecordRowElement.ts', 'blocks/record-table/RecordTableElement.ts', 'blocks/renderers/pagination/index.ts', 'blocks/renderers/audit-timeline/index.ts',
      'blocks/renderers/decision-trace/index.ts', 'blocks/renderers/status-indicator/index.ts', 'plugs/webvalidation/stripFrameworkMarkup.ts', 'tools/gen-wrapper/cli.ts',
      'blocks/renderers/upgrader/analyzers/modelComponent.ts'].map(path => ['frontier-ui/frontierui', path]),
    [WE, 'vitest.setup.ts'], [WE, 'vitest.shared.ts'], [WE, 'vitest.globalSetup.mjs'],
    [WE, 'blocks/renderers/jsx/htmlToJsx.ts'], [WE, 'blocks/renderers/jsx/dialect.ts'], [WE, 'src/_data/site.cjs'], [WE, 'src/_data/new.mjs'],
    [WE, 'src/posts/posts.11tydata.js'], [WE, 'src/page.11ty.cjs'], [WE, 'tsconfig.json'], [WE, '.nvmrc'],
    ['frontier-ui/frontierui', 'blocks/renderers/data-table/renderDataTable.ts'], ['frontier-ui/frontierui', 'tools/data-table-build/cli.ts'],
    ['frontier-ui/frontierui', 'webtheme/tokens.ts'], ['frontier-ui/frontierui', 'plugs/webtheme/emitCss.ts'], ['frontier-ui/frontierui', 'tsconfig.tools.json'],
    ['frontier-ui/frontierui', 'blocks/badge/Badge.ts'], ['frontier-ui/frontierui', 'blocks/card/Card.ts'], ['frontier-ui/frontierui', 'blocks/tag/Tag.ts'],
    ['frontier-ui/frontierui', 'blocks/light-leaf/pieces.ts'], ['frontier-ui/frontierui', 'blocks/renderers/component-render/buildHarness.ts'],
    ['frontier-ui/frontierui', 'blocks/renderers/serializeMarkup.ts'], ['longshoreai/longshore', 'packages/trial/src/drive.mjs'],
    [WE, 'blocks/trusted-html/TrustedHtmlBehavior.ts'], ['frontier-ui/frontierui', 'blocks/rich-text-editor/sanitize.ts'],
    ['frontier-ui/frontierui', 'plugs/webvalidation/CustomSanitizerRegistry.ts'], ['frontier-ui/frontierui', 'blocks/renderers/escapeMarkup.ts'],
    ['frontier-ui/frontierui', 'plugs/core/attributeSafety.ts'], ['frontier-ui/frontierui', 'plugs/webdirectives/ssr/unsafePlaces.ts'],
    ['frontier-ui/frontierui', 'blocks/breadcrumb/Breadcrumb.ts'], ['frontier-ui/frontierui', 'plugs/guardsUnplugged.ts'],
    ['plateauapp/plateau-app', 'src/backlog-view/backlog-view.ts'], ['plateauapp/plateau-app', 'src/plateau/view-docs/document.ts'],
    ['plateauapp/plateau-app', 'tools/explorer/authRecipe.ts'], ['plateauapp/plateau-app', 'src/delivery/delivery-validate.ts'],
    ['plateauapp/plateau-app', 'packages/saas/src/profiles/gate-enforcement.ts'],
    [WE, 'reports/2026-06-03-declarative-component-element.md'], [WE, 'schemas/worker-result.v1.json'],
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['src/jwt.ts', 'src/cookie.ts', 'src/cookies.ts', 'src/cors.ts', 'src/csp.ts', 'src/acl.ts', 'src/roles.ts',
      'src/passkey.ts', 'src/webauthn.ts', 'src/privateKey.ts', 'src/private-key.ts', 'src/_headers', 'public/_redirects', '.mcp.json', 'GEMINI.md'].map(path => [repo, path])),
    [WE, 'playwright.config.ts'], [WE, 'playwright.layout.config.ts'], [WE, 'tests/visual/home.spec.ts'], [WE, 'tests/interaction/serve.mjs'],
    [WE, 'blocks/x/__tests__/tests/visual.spec.ts'], [WE, 'tests/content/tests/visual-pages.spec.ts'],
    ['plateauapp/plateau-app', 'src/plateau/older.ts'],
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['.gitignore', 'tools/.gitignore', 'src/auth.ts', 'src/auth/check.ts', 'src/session.ts', 'src/token.ts',
      'src/api-token.mjs', 'src/middleware.ts', 'src/authGuard.ts', 'src/useAuth.ts', 'src/accessToken.ts', 'src/APIToken.ts', 'src/sessionStore.ts',
      'src/signIn.ts', 'src/apiKey.ts', 'src/apiToken.ts', 'src/sessions.ts', 'src/sessions/store.ts', 'src/sessionStores.ts',
      'src/accessTokens.ts', 'src/apiTokens.ts', 'src/tokens.ts', 'src/auths.ts', 'src/middlewares.ts',
      'src/designAuth.ts', 'src/designSessions.ts', 'src/designMiddlewares.ts'].map(path => [repo, path])),
    // a folder word in Plateau's types folder does not count there (below)
    ...Object.keys(WAY_IN_PATHS).filter(repo => repo !== 'plateauapp/plateau-app').map(repo => [repo, 'src/plateau/types/sessions/views.ts']),
    // Rows written out, so that dropping one from the list fails here.
    ...['src/plateau/data/sign-out.ts', 'src/logout.ts', 'src/signOut.ts', 'tools/local/serve-page.mjs', 'tools/local/run.mjs', 'tools/local/page/key.ts',
      'src/plateau/data/site-stream.ts', 'src/mock-server/server.ts', 'packages/saas/src/profiles/roster.ts',
      'live-hosted.js', 'wip-relay.js', 'src/return-to.ts', 'src/main.ts', 'src/plateau/source.ts', 'src/plateau/shell.ts', 'src/build-runner/run.ts', 'tools/wip-publisher/send.mjs']
      .map(path => ['plateauapp/plateau-app', path]),
    // npm ci takes npm-shrinkwrap.json before package-lock.json.
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['package-lock.json', 'npm-shrinkwrap.json', 'tools/npm-shrinkwrap.json'].map(path => [repo, path])),
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['CLAUDE.md', 'AGENTS.md', 'docs/agent/platform-decisions.md', 'agent-memory-src/note.md'].map(path => [repo, path])),
    // One path for every other entry: the names that count in each repository, then each repository's own.
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['src/sign-in.ts', 'src/sign-out.ts', 'src/signed-out.html', 'src/login.ts', 'src/logout.ts', 'src/oauth.ts',
      'src/session-role.ts', 'wrangler.toml', 'worker.js', 'functions/api.js', 'vite.config.mts', 'vitest.setup.ts', 'vitest.shared.ts', 'vitest.globalSetup.mjs',
      '.env.local', '.dev.vars', 'src/client-secret.ts', 'src/credentials.ts', 'src/password.ts', 'src/api-key.ts', 'src/scrub.mjs', 'src/redact.mjs',
      'tools/package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', 'patches/a.patch', '.github/workflows/ci.yml',
      'release-please-config.json', '.githooks/pre-push', '.husky/pre-commit', '.claude/settings.json', '.gitmodules', 'tools/.gitattributes',
      'src/could-let-somebody-in.mjs', 'src/sanitize.ts', 'src/sanitise.ts', 'src/escapeMarkup.ts', 'src/escape-markup.ts', 'src/escapeHtml.ts', 'src/escape-html.ts',
      'src/htmlEscape.ts', 'src/html-escape.ts', 'src/trusted-html.ts', 'src/trustedHtml.ts', 'src/trusted-type.ts', 'src/trustedType.ts', 'src/permissions.ts',
      'src/authorize.ts', 'src/authentication.ts', 'src/allowlist.ts', 'src/allow-list.ts', 'src/denylist.ts', 'src/deny-list.ts', 'src/csrf.ts', 'src/xss.ts',
      'src/content-security.ts', 'src/access-control.ts'].map(path => [repo, path])),
    ...['guard/index.ts', 'identity/index.ts', 'permissions/index.ts', 'src/page.liquid', '.eleventy.js', 'webtraits/intentProfileResolver.ts', 'PUBLIC-CONTENT.md',
      'skills-src/conveyor/runner.mjs', 'blocks/renderers/report/renderReport.ts', 'blocks/adapters/report/exportReport.ts', 'blocks/router/sitemap-emitter.ts',
      'src/assets/js/plug-parity.js', 'config/constellation-ownership.json', 'webeverything.config.json', 'scripts/lib/red-team-gate.mjs',
      'scripts/lib/review-red-team-history.mjs', 'scripts/lib/settings-safe-direction.mjs'].map(path => [WE, path]),
    ...['tools/org-database/local.mjs', 'src/plateau/standards/view.ts', 'src/wip/page.ts', 'mocks/api/me.json', 'src/backlog-view/queue-view.ts', 'dev/run.mjs',
      'tools/dev-panel/panel.ts', 'packages/dev-browser/index.ts', 'packages/extensions/index.ts', 'src/explorer-runs/index.ts', 'tests/fixtures/board-seeds.ts',
      'packages/saas/src/web-docs/seed.ts', 'src/diagnostics/report.ts', 'tools/drain-daemon/daemon.mjs', 'scripts/release.mjs', 'src/route-mounts.ts',
      'src/platform-manager/governance.ts', 'src/component-assembler/assembler.ts', 'src/development-guide/skills-catalog.ts', 'packages/saas/src/control-plane/dashboard.ts',
      'packages/core/src/conformance-engine/conformanceEmbed.ts', 'packages/tooling/src/compatibility-map/dashboard.ts'].map(path => ['plateauapp/plateau-app', path]),
    ...['plugs/webidentity/index.ts', 'webpolicy/index.ts', 'embed/embed.ts', 'tools/maas/server.mjs', '.eleventy.js', 'tools/intent-resolver/catalog.ts', '.nvmrc',
      'scripts/release.mjs', 'web-everything.commit', 'packages/auto-update-orchestrator/index.ts', 'blocks/content-security/index.ts', 'blocks/guard/index.ts',
      'plugs/webguards/index.ts', 'plugs/webdirectives/CustomCommentParser.ts', 'plugs/webexpressions/ExplicitHTMLInsertion.patch.ts',
      'packages/component-compiler/src/htmlToJsx.ts', 'compiler/src/component-transform/imperative.ts', 'blocks/renderers/component/declarativeComponent.ts',
      'blocks/renderers/upgrader/upgraderEngine.ts', 'blocks/resource-loader/traits/withReplacement.ts', 'blocks/story-canvas/StoryCanvasElement.ts',
      'blocks/master-detail/MasterDetailBehavior.ts'].map(path => ['frontier-ui/frontierui', path]),
    ...['packages/runner-local/src/index.mjs', 'packages/executor-local/src/index.mjs', 'packages/builder/src/index.mjs', 'packages/starter/src/index.mjs',
      'packages/rehearse/src/index.mjs', 'packages/workspaces/src/index.mjs', 'packages/forge-github/src/index.mjs', 'packages/model-claude/src/index.mjs',
      'packages/core/src/index.mjs', 'packages/ports/src/index.mjs', 'ports/forge.json', 'scripts/release.mjs', 'conformity.policy.json',
      'packages/conformity/src/index.mjs', 'packages/confine/src/index.mjs', 'packages/security-rules/src/index.mjs'].map(path => ['longshoreai/longshore', path]),
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['src/oidc.ts', 'src/saml.ts', 'src/rbac.ts', 'src/authn.ts', 'src/authz.ts', 'src/signin.ts', 'src/signout.ts',
      'src/signup.ts', 'src/sign-up.ts', 'src/apikey.ts', 'src/privatekey.ts', 'src/accesscontrol.ts',
      '.codex/config.toml', '.agents/notes.md', '.cursor/rules/a.mdc', '.conveyor/anything.mjs'].map(path => [repo, path])),
    ...['workbench/manifestBridge.ts', 'workbench/mount.ts', 'blocks/draft-persistence/coedit.ts', 'plugs/webrealtime/provider.ts']
      .map(path => ['frontier-ui/frontierui', path]),
    // Plateau files that import a sign-in or access module.
    ...['src/plateau/open-count.ts', 'src/plateau/simulator/from-sent.ts', 'src/plateau/simulator/store.ts', 'tools/explorer/cli.ts',
      'tools/explorer/docsSiteHarness.ts', 'tools/explorer/gateRunner.ts', 'tools/explorer/playwrightDriver.ts', 'tools/explorer/routeSweep.ts',
      'tools/explorer/workbenchHarness.ts'].map(path => ['plateauapp/plateau-app', path]),
  ];
  it.each(KNOWN)('a known way in answers yes: %s %s', (repo, path) => {
    expect(ask(repo, path)).toMatchObject({ answer: true });
  });

  it.each(Object.keys(WAY_IN_PATHS))('every list entry of %s has a path of its own written out above', repo => {
    // `every list entry answers yes` reads the list itself, so it can't notice a dropped entry; the paths above can.
    // The floor has its own test (protected-path-floor.test.mjs).
    const paths = KNOWN.filter(([of]) => of === repo).map(([, path]) => path);
    expect(Object.values(WAY_IN_PATHS[repo]).flat().filter(entry => !GUARD_FLOOR.includes(entry) && !paths.some(path => matchesSome(path, [entry])))).toEqual([]);
  });

  // Usual names of an access check, each as its words. Kept independent of the list.
  const USUAL = ['oidc', 'sso', 'saml', 'mfa', 'otp', 'rbac', 'authn', 'authz', 'admin', 'sign up', 'sign in', 'sign out', 'log in', 'log out',
    'api key', 'private key', 'access control'].map(name => name.split(' '));
  const cap = word => word[0].toUpperCase() + word.slice(1);
  const forms = words => [...new Set([words.join('-'), words.join('_'), words[0] + words.slice(1).map(cap).join(''), words.join('')])];
  it.each(USUAL.flatMap(forms))('a usual access name answers yes in every repository: %s', name => {
    for (const repo of Object.keys(WAY_IN_PATHS)) {
      for (const path of [`src/${name}.ts`, `src/${name}/check.ts`]) expect(ask(repo, path), `${repo} ${path}`).toMatchObject({ answer: true });
    }
  });

  it.each(['src/middleWare.ts', 'src/enableSSO.ts', 'src/OIDCClient.ts', 'src/MFASetup.ts', 'src/admins.ts', 'src/administrator.ts', 'src/administration/page.ts',
    'src/user_admin.ts', 'src/sign_in.ts'])('another spelling of an access name answers yes: %s', path => {
    for (const repo of Object.keys(WAY_IN_PATHS)) expect(ask(repo, path), repo).toMatchObject({ answer: true });
  });

  it.each(['src/lossofocus.ts', 'src/lossOfFocus.ts', 'src/blotPlot.ts', 'src/badminton.ts', 'src/blog-outline.ts', 'src/catalog-input.ts'])(
    'a short access name inside another word answers no: %s', path => {
      for (const repo of Object.keys(WAY_IN_PATHS)) expect(ask(repo, path), repo).toMatchObject({ answer: false });
    });

  it('every relative import and setup file of the root test config answers yes', () => {
    const config = readFileSync(new URL('../../../vitest.config.ts', import.meta.url), 'utf8');
    const loaded = [...new Set([...config.matchAll(/(?:from |['"`])['"]?(\.\/[\w./-]+)['"]/g)].map(m => m[1].slice(2)))]
      .filter(path => /^(vitest\.|scripts\/)/.test(path));
    expect(loaded).toEqual(expect.arrayContaining(['vitest.shared', 'vitest.setup.ts', 'vitest.globalSetup.mjs', 'scripts/test-cache/trace-setup.mjs']));
    for (const path of loaded) expect(ask(WE, /\.(ts|mjs)$/.test(path) ? path : `${path}.ts`), path).toMatchObject({ answer: true });
  });

  // update-visual-baselines.yml runs these beside a token that may write to the repository.
  it('every file a server of the root browser-test config runs answers yes', () => {
    const config = readFileSync(new URL('../../../playwright.config.ts', import.meta.url), 'utf8');
    const commands = [...config.matchAll(/^\s*command:\s*(['"`])(.*)\1,\s*$/gm)].map(m => m[2]);
    expect(commands).toHaveLength(config.match(/\bcommand:/g).length);
    const files = commands.flatMap(command => command.split(/\s+/).filter(word => /^[\w./-]+\.[cm]?[jt]s$/.test(word)));
    expect(files).toContain('tests/interaction/serve.mjs');
    for (const path of files) expect(ask(WE, path), path).toMatchObject({ answer: true });
  });

  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const isFile = (path, probe = { existsSync, statSync }) => {
    const file = posix.normalize(path);
    // Quoted parent references can name a sibling checkout or the live lane pool. This scan owns repository files only.
    if (posix.isAbsolute(file) || file === '..' || file.startsWith('../')) return false;
    return probe.existsSync(join(root, file)) && probe.statSync(join(root, file)).isFile();
  };

  it('import scanning stays inside the repository before probing the filesystem', () => {
    const probe = { existsSync: vi.fn(existsSync), statSync: vi.fn(statSync) };
    for (const path of ['..', '../', '../package.json', 'scripts/../../', 'scripts/../../package.json', posix.resolve(root, '..')])
      expect(isFile(path, probe), path).toBe(false);
    expect(probe.existsSync).not.toHaveBeenCalled();
    expect(probe.statSync).not.toHaveBeenCalled();
    expect(isFile('package.json', probe)).toBe(true);
    expect(isFile('scripts/../package.json', probe)).toBe(true);
    expect(probe.statSync).toHaveBeenCalledTimes(2);
  });

  it('a file of ours with the name or an export of a guard answers yes, or stands in a short list with a reason', () => {
    const NOT_A_GUARD = {
      'capability-manifest/guard.ts': 'warns a developer in dev mode and blocks nothing',
      'contracts/guard.ts': 'types only',
      'tools/trait-enforcer/traitManifestContract.ts': 'the characters allowed in a trait name',
    };
    const word = /sanitiz|sanitis|escape|trusted|isadmin|permission|allow|authori[sz]|authenti|csrf|xss|guard/i;
    const skipped = new Set(['node_modules', '__tests__', '__mocks__', 'tests', 'fixtures', 'dist', '_site', 'coverage', 'test-results', 'playwright-report']);
    const all = dir => readdirSync(join(root, dir), { withFileTypes: true }).filter(e => !skipped.has(e.name) && !e.name.startsWith('.'))
      .flatMap(e => (e.isDirectory() ? all(posix.join(dir, e.name)) : e.isFile() ? [posix.join(dir, e.name)] : []));
    const exported = path => [...readFileSync(join(root, path), 'utf8')
      .matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm)].map(m => m[1]);
    const unlisted = all('.').filter(path => /\.([cm]?[jt]sx?|njk|html)$/.test(path) && !/\.(test|spec)\./.test(path) && !ask(WE, path).answer)
      .filter(path => word.test(posix.basename(path)) || exported(path).some(name => word.test(name)));
    const excused = path => Object.keys(NOT_A_GUARD).find(start => path === start || (start.endsWith('/') && path.startsWith(start)));
    expect(unlisted.filter(path => !excused(path))).toEqual([]);
    // An entry nothing needs any more is removed, so the list stays short.
    expect([...new Set(unlisted.map(excused))].filter(Boolean).sort()).toEqual(Object.keys(NOT_A_GUARD).sort());
  });

  it('a file of ours that escapes markup itself, or writes text as markup, answers yes', () => {
    const own = /&lt;|\b(?:inner|outer)HTML\s*\+?=[^=]|insertAdjacentHTML\(|document\.write\(|setHTMLUnsafe\(|\bsrcdoc\s*=[^=]/;
    // Pages to look at and test data; nobody signs in there and no job with a key loads them.
    const plain = /^(demos|reports|conformance-vectors|docs)\//;
    const skipped = new Set(['node_modules', '__tests__', '__fixtures__', 'tests', 'fixtures', 'dist', '_site', 'coverage', 'test-results', 'playwright-report']);
    const all = dir => readdirSync(join(root, dir), { withFileTypes: true }).filter(e => !skipped.has(e.name) && !e.name.startsWith('.'))
      .flatMap(e => (e.isDirectory() ? all(posix.join(dir, e.name)) : e.isFile() ? [posix.join(dir, e.name)] : []));
    const code = all('.').filter(path => /\.([cm]?[jt]sx?|html)$/.test(path) && !/\.(test|spec)\./.test(path) && !plain.test(path));
    const writing = code.filter(path => own.test(readFileSync(join(root, path), 'utf8')));
    expect(writing).toEqual(expect.arrayContaining(['blocks/renderers/decision-trace/renderDecisionTrace.ts', 'src/assets/js/backlog-active.js']));
    expect(writing.filter(path => !ask(WE, path).answer)).toEqual([]);
  });

  it('a file of ours that checks a message origin or takes messages answers yes', () => {
    const takes = /\b(?:event|evt|ev|e|msg|message)\??\.origin\s*[!=]==|[!=]==\s*(?:event|evt|ev|e)\??\.origin\b|addEventListener\(\s*['"`]message['"`]|\bonmessage\s*=/;
    const plain = /^(demos|reports|conformance-vectors|docs)\//;
    const skipped = new Set(['node_modules', '__tests__', '__fixtures__', 'tests', 'fixtures', 'dist', '_site', 'coverage', 'test-results', 'playwright-report']);
    const all = dir => readdirSync(join(root, dir), { withFileTypes: true }).filter(e => !skipped.has(e.name) && !e.name.startsWith('.'))
      .flatMap(e => (e.isDirectory() ? all(posix.join(dir, e.name)) : e.isFile() ? [posix.join(dir, e.name)] : []));
    const taking = all('.').filter(path => /\.([cm]?[jt]sx?|njk|html)$/.test(path) && !/\.(test|spec)\./.test(path) && !plain.test(path))
      .filter(path => takes.test(readFileSync(join(root, path), 'utf8')));
    expect(taking.length).toBeGreaterThan(0);
    expect(taking.filter(path => !ask(WE, path).answer)).toEqual([]);
  });

  const walk = dir => readdirSync(join(root, dir), { withFileTypes: true }).filter(e => e.name !== 'node_modules' && e.name !== '__tests__')
    .flatMap(e => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  /** Every file of this repository that `roots` load: relative imports, and quoted paths to code (bundled, read and run). */
  const loadedBy = roots => {
    // Nothing to start from would pass every check below without looking at anything.
    if (!roots.length) throw new Error('no entries to scan');
    const seen = new Set(), queue = [...roots];
    while (queue.length) {
      const file = queue.shift();
      if (seen.has(file)) continue;
      seen.add(file);
      if (!/\.([cm]?js|tsx?)$/.test(file)) continue;
      // Block comments stay in: a `/*` inside a line comment would hide every import below it, and one import too many is safe.
      const code = readFileSync(join(root, file), 'utf8').replace(/^\s*\/\/.*$/gm, '');
      for (const [, imported, quoted] of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"`](\.[^'"`$\n]*)['"`]|['"`](\/?\.\.\/[\w./-]+)['"`]/g)) {
        const at = posix.join(posix.dirname(file), imported ?? `./${quoted.replace(/^\//, '')}`);
        const hit = [at, `${at}.ts`, `${at}.tsx`, `${at}.js`, `${at}.mjs`, `${at}.cjs`, `${at}/index.ts`, `${at}/index.js`, `${at}/index.mjs`].find(candidate => isFile(candidate));
        // Other tests write state under `.conveyor/` while this one runs; nothing there is a file of the repository.
        if (hit && !hit.startsWith('.conveyor/')) queue.push(hit);
      }
    }
    return [...seen];
  };

  const deployEntries = paths => paths.filter(path => /\.[cm]?js$/.test(path)); // Eleventy runs JavaScript only

  it('empty deploy build entries fail coverage', () => {
    expect(() => loadedBy(deployEntries(['src/page.njk']))).toThrow('no entries to scan');
  });

  it('empty build entry list fails coverage', () => {
    expect(() => loadedBy([])).toThrow('no entries to scan');
  });

  it('an import below a line comment that holds a block-comment opener is followed', () => {
    expect(loadedBy(['src/_data/backlog.js'])).toContain('scripts/lib/raised-by.cjs');
  });

  it('everything the deploy build loads answers yes', () => {
    const roots = deployEntries(['.eleventy.js', 'worker.js', 'scripts/lib/settings-registry.mjs', 'scripts/check-site-asset-size.mjs', ...walk('eleventy'), ...walk('src/_data'),
      ...walk('src').filter(path => /\.11ty(data)?\./.test(path))]);
    const loaded = loadedBy(roots);
    expect(loaded).toEqual(expect.arrayContaining(['blocks/renderers/jsx/htmlToJsx.ts', 'blocks/renderers/jsx/eventHandlerForm.ts',
      'blocks/renderers/jsx/render-strategy/crossStrategy.ts', 'scripts/lib/component-tokens.mjs', 'scripts/validation-normalize/index.mjs',
      'scripts/lib/raised-by.cjs', 'scripts/lib/backlog-index.cjs', 'scripts/lib/related-report.cjs', 'scripts/lib/scope-glob-overlap.cjs']));
    expect(loaded.filter(path => !ask(WE, path).answer)).toEqual([]);
  });

  // The review, repair and merge services are among the operations and conveyor scripts.
  it('everything check-standards, an operation or a service loads answers yes', () => {
    const roots = ['scripts/check-standards.mjs', ...['scripts/operations', 'scripts/conveyor', 'scripts/readiness'].flatMap(walk)]
      .filter(path => /\.[cm]?js$/.test(path) && !NOT_A_WAY_IN[WE].some(out => path.startsWith(out)));
    const loaded = loadedBy(roots);
    expect(loaded.length).toBeGreaterThan(roots.length);
    expect(loaded.filter(path => NOT_A_WAY_IN[WE].some(out => path.startsWith(out)))).toEqual([]);
    expect(loaded.filter(path => !ask(WE, path).answer)).toEqual([]);
  });

  // The drain loads the policy; with the store it loaded the daemon-rebuild modules too.
  it('importing the red-team policy does not load the scorecard store', () => {
    const store = 'scripts/conveyor/run-scorecard-store.mjs';
    // Static imports only: they are what loading the module loads.
    const imported = start => {
      const seen = new Set([start]);
      for (const file of seen) {
        // Block comments stay in here too; an import line inside one does not start with `import`.
        const code = readFileSync(join(root, file), 'utf8');
        for (const [, spec] of code.matchAll(/^(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+\.[cm]?js)['"]/gm)) seen.add(posix.join(posix.dirname(file), spec));
      }
      return [...seen];
    };
    expect(imported('scripts/lib/review-red-team-history.mjs')).toContain(store);
    expect(imported('scripts/lib/review-red-team-policy.mjs')).not.toContain(store);
  });

  it.each(['src/tokens.css', 'src/design-tokens/colors.ts', 'src/design-token-theming.css', 'src/author.css', 'src/authors.ts', 'blocks/tokenizer.ts', 'src/designTokens.ts',
    'src/designToken.ts', 'src/authorCard.ts'])(
    'a word that only looks like an access name answers no: %s', path => {
      for (const repo of Object.keys(WAY_IN_PATHS)) expect(ask(repo, path), repo).toMatchObject({ answer: false });
    });

  it('a template that runs code when the site is built answers yes', () => {
    const runsCode = /^\uFEFF?---[ \t]*(js|javascript)\b/i;
    expect(runsCode.test('---js\n{}\n---\n')).toBe(true);
    const templates = walk('src').filter(path => /\.(njk|md|html|liquid)$/.test(path));
    expect(templates.length).toBeGreaterThan(0);
    expect(templates.filter(path => runsCode.test(readFileSync(join(root, path), 'utf8')) && !ask(WE, path).answer)).toEqual([]);
  });

  it('one listed path among plain ones answers yes and names it', () => {
    expect(ask(WE, 'blocks/a.ts', 'worker.js')).toEqual({ answer: true, reason: 'reachable from outside: worker.js' });
  });

  it.each([
    ['unknown repository', { repo: 'someone/else', paths: ['blocks/a.ts'], complete: true }],
    ['inherited name', { repo: 'constructor', paths: ['blocks/a.ts'], complete: true }],
    ['no repository', { paths: ['blocks/a.ts'], complete: true }],
    ['empty list', { repo: WE, paths: [], complete: true }],
    ['no list', { repo: WE, complete: true }],
    ['cut-off list', { repo: WE, paths: ['blocks/a.ts'], complete: false }],
    ['unstated completeness', { repo: WE, paths: ['blocks/a.ts'] }],
    ['quoted path', { repo: WE, paths: ['"blocks/\\303\\251.ts"'], complete: true }],
    ['climbing path', { repo: WE, paths: ['blocks/../worker.js'], complete: true }],
    ['non-text path', { repo: WE, paths: [null], complete: true }],
    ['nothing at all', undefined],
  ])('fails closed on %s', (_name, change) => {
    expect(couldLetSomebodyIn(change).answer).toBe(true);
  });
});

describe('Plateau files that are off the list', () => {
  const PL = 'plateauapp/plateau-app';
  const data = name => `src/plateau/data/${name}`;
  const types = name => `src/plateau/types/${name}`;

  // The review names cleanup modules without their full paths. Retain those names
  // throughout both page trees, including nested modules and their guard tests.
  const cleanupPaths = ['data-screen', 'watch', 'detail', 'past'].flatMap(name =>
    ['data', 'types'].flatMap(folder => ['', 'nested/'].flatMap(prefix =>
      [`${name}.ts`, `${name}.test.ts`, `${name}/index.ts`]
        .map(file => `src/plateau/${folder}/${prefix}${file}`))));
  it.each(cleanupPaths)('retains switched-off data cleanup and its guards: %s', path => {
    expect(ask(PL, path).answer).toBe(true);
    expect(waysIn({ repo: PL, paths: [path], complete: true }).ways['guard-on-one-of-these']).toContain(path);
  });

  it.each([data('Watch.ts'), types('nested/PAST.test.ts'), types('Detail/index.ts')])(
    'retains cleanup names regardless of case: %s', path => {
      expect(ask(PL, path).answer).toBe(true);
      expect(waysIn({ repo: PL, paths: [path], complete: true }).ways['guard-on-one-of-these']).toContain(path);
    },
  );

  it.each([data('watchwords.ts'), types('pastel.test.ts'), types('details/index.ts')])(
    'does not mistake a longer page name for a cleanup module: %s', path => {
      expect(ask(PL, path).answer).toBe(false);
      expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toEqual([]);
    },
  );

  // Reported guards and sibling live suites, independent of the retention list.
  const guardPaths = [
    'scripts/live-policy.test.mjs', 'scripts/live-machines-states.test.mjs',
    'scripts/live-machines-only.test.mjs', 'scripts/live-machines-list36.test.mjs',
    'scripts/live-figures-machines-now.test.mjs', 'scripts/live-usage-page.test.mjs',
    data('stored-requests.test.ts'), data('site-stream.test.ts'), data('text-only.test.ts'), data('dom-links.test.ts'),
    data('things-store.ts'), 'src/return-to.test.ts', 'src/telemetry/telemetry-api.test.ts',
    types('brief/reports.test.ts'), types('brief/reports-findings.test.ts'), types('reviews/open.test.ts'),
    types('capacity/capacity.test.ts'), types('after-review/details.test.ts'),
  ];
  it.each([...cleanupPaths, ...guardPaths])('keeps review for guard edits and rename sources: %s', path => {
    expect(ask(PL, path).answer).toBe(true);
    expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toContain(path);
    const read = {
      repo: PL, degraded: false, hasReferralRecord: false, hadSecurityFinding: false, diffScored: true,
      netBasis: { rev: 'a'.repeat(40), scored: true },
    };
    expect(redTeamPathsNoWayIn({ repo: PL, read: {
      ...read, netChangedFiles: [data('page.ts'), path], netRenameSources: [],
    } })).toBe(false);
    expect(redTeamPathsNoWayIn({ repo: PL, read: {
      ...read, netChangedFiles: [data('page.ts')], netRenameSources: [path],
    } })).toBe(false);
  });

  it.each(['data', 'types'].flatMap(folder => ['js', 'cjs', 'mjs', 'jsx', 'mts', 'cts', 'tsx', 'sh', 'py', 'html', 'wasm', 'd.ts', 'made-up']
    .flatMap(extension => [extension, extension.toUpperCase()])
    .map(extension => `src/plateau/${folder}/x/brand-new.${extension}`)))(
    'retains every kind of file but the known page kinds in both page folders: %s', path => {
      expect(ask(PL, path).answer).toBe(true);
      expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toContain(path);
    },
  );

  it.each([
    'scripts/live-policy.test.mjs', 'scripts/live-machines-states.test.mjs',
    'scripts/live-machines-only.test.mjs', types('after-review/details.test.ts'),
    data('figures.ts'), data('format.ts'), data('things-store.ts'), data('live/index.ts'), data('stored-requests.test.ts'), data('site-stream.test.ts'), data('unsent.test.ts'),
    'src/return-to.test.ts', 'src/diagnostics/transport.test.ts', 'src/mock-server/server.test.ts',
    // they guard what may be shown, what a route tells and how older pages write markup
    'src/telemetry/telemetry-api.test.ts', 'src/explorer-history/explorer-history.test.ts', 'src/explorer-runs/runsPage.test.ts',
    'src/graduation/graduation-view.test.ts', types('brief/reports.test.ts'), types('brief/reports-findings.test.ts'),
  ])('retains sign-out cleanup and tests guarding kept modules: %s', path => {
    expect(ask(PL, path).answer).toBe(true);
    expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toContain(path);
    expect(redTeamPathsNoWayIn({ repo: PL, read: {
      repo: PL, degraded: false, hasReferralRecord: false, hadSecurityFinding: false, diffScored: true,
      netBasis: { rev: 'a'.repeat(40), scored: true }, netChangedFiles: [path], netRenameSources: [],
    } })).toBe(false);
  });

  // Synthetic co-named tests also stay if they are added alongside any of these modules.
  it.each([
    ...['live', 'site-stream', 'unsent', 'dom', 'closed-links', 'figures', 'format'].map(name => data(`${name}.test.ts`)),
    types('brief/report-page.test.ts'), types('brief/report-pictures.test.ts'),
    'src/diagnostics/nested/plain.test.ts', 'src/mock-server/nested/plain.test.ts',
  ])('retains co-named guard tests and nested guard suites: %s', path => {
    expect(ask(PL, path).answer).toBe(true);
    expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toContain(path);
  });

  it.each([
    // the two page folders, whatever word a folder there holds
    data('page.ts'), types('changes/views.ts'), types('sessions/views.ts'), types('backlog/documents/ready.view.json'), types('brief/shape.d.mts'),
    // style sheets under src/
    'src/styles/main.css', 'src/admin/page.css', 'src/backlog-view/board.css', 'src/plateau/view-docs/page.css',
    // tests of the pages
    'src/plateau/delivery-dated.test.ts', types('plan/plan.test.ts'), data('words.test.ts'),
    // in scripts/
    'scripts/live-figures-accepted.json',
    // known names that hold a word and show pages only
    data('role-words.ts'), data('whole-session.ts'), types('capacity/roles.ts'), types('context/session.test.ts'),
    types('reviews/unknown-role.test.ts'), types('sessions/sessions.test.ts'),
  ])('is off: %s', path => {
    expect(ask(PL, path)).toEqual({ answer: false, reason: 'no path is behind one of the five ways in' });
    expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toEqual([]);
  });

  it.each([
    ...['live-policy', 'live-machines-states', 'live-machines-only', 'live-machines-list36',
      'live-figures-machines-now', 'live-usage-page'].map(name => `scripts/${name}.test.mjs`),
    ...['live.ts', 'site-stream.ts', 'stored-keys.ts', 'stored-requests.test.ts', 'sign-in.ts', 'sign-out.ts', 'unsent.ts', 'dom.ts', 'closed-links.ts',
      'text-only.test.ts', 'dom-links.test.ts'].map(data),
    ...['brief/report-page.ts', 'brief/report-pictures.ts', 'feed/standard/schema.json', 'off-pages.test.ts', 'private-pages.test.ts',
      'reviews/open.test.ts', 'capacity/capacity.test.ts', 'after-review/details.test.ts'].map(types),
    // code that can send data, also a new file
    data('values.mjs'), data('brand-new.mjs'), data('brand-new.js'), data('brand-new.cjs'), types('order/records.mjs'), types('x/brand-new.mts'),
    // the file's own name holds a word
    data('session.ts'), types('x/auth-view.ts'), types('x/useSignIn.ts'), data('permissions.json'), types('x/sanitize.ts'), data('redact.ts'),
    types('x/admin.d.mts'), 'src/styles/login.css', 'src/plateau/token.test.ts', types('sessions/session.ts'),
    // tests of these folders stay
    ...['plateau/view-docs', 'plateau/standards', 'backlog-view', 'wip', 'signed-out'].map(folder => `src/${folder}/a.test.ts`),
    // all else as before
    'src/admin/page.test.ts', 'scripts/live-adapter-auto.test.mjs', 'scripts/live-policy.mjs', 'tools/live-adapters/a.test.mjs', '.github/workflows/ci.yml',
    'src/plateau/shell.ts', 'src/plateau/view-docs/document.ts', 'package.json',
  ])('stays: %s', path => {
    expect(ask(PL, path)).toMatchObject({ answer: true });
    expect(Object.values(waysIn({ repo: PL, paths: [path], complete: true }).ways).flat()).toContain(path);
  });

  it.each([
    'SRC/plateau/data/page.ts', 'src/Plateau/data/page.ts', 'src\\plateau\\data\\page.ts', './src/plateau/data/page.ts',
    'src/plateau/types/../../main.ts', data('./live.ts'), data('/live.ts'), data('live.ts:42'), data('page.ts '), `"${data('page.ts')}"`,
    data('Live.ts'), data('Stored-Keys.ts'), data('new.MJS'), 'src/plateau/View-Docs/a.test.ts', 'scripts/Live-Policy.test.mjs',
  ])('another spelling of a path is not off: %s', path => {
    expect(ask(PL, path)).toMatchObject({ answer: true });
  });

  it('a renamed file whose old name stays answers yes', () => {
    expect(ask(PL, types('x/moved.ts'), data('live.ts'))).toEqual({ answer: true, reason: `sign-in and access: ${data('live.ts')}` });
  });

  it('a mixed change is asked about every file that is not off', () => {
    const paths = [data('page.ts'), 'src/plateau/shell.ts', 'src/admin/page.css'];
    expect(ask(PL, ...paths)).toEqual({ answer: true, reason: 'sign-in and access: src/plateau/shell.ts' });
    expect(waysIn({ repo: PL, paths, complete: true }).ways[WAY_IDS['sign-in and access']]).toEqual(['src/plateau/shell.ts']);
  });

  it('a list that is incomplete or holds an unreadable path answers as before', () => {
    expect(couldLetSomebodyIn({ repo: PL, paths: [data('page.ts')], complete: false })).toEqual({ answer: true, reason: 'file list missing or cut off' });
    expect(ask(PL, data('page.ts'), data('../x.ts'))).toEqual({ answer: true, reason: 'unreadable path' });
  });

  it('no other repository has a shorter list', () => {
    for (const repo of Object.keys(WAY_IN_PATHS).filter(name => name !== PL))
      for (const path of ['src/admin/page.css', 'src/admin/page.test.ts', data('session.ts')]) expect(ask(repo, path), `${repo} ${path}`).toMatchObject({ answer: true });
  });

  it('the red team is left out only when every file is off or on no list', () => {
    const noWayIn = paths => redTeamPathsNoWayIn({ repo: PL, read: {
      repo: PL, degraded: false, hasReferralRecord: false, hadSecurityFinding: false, diffScored: true,
      netBasis: { rev: 'a'.repeat(40), scored: true }, netChangedFiles: paths, netRenameSources: [],
    } });
    expect(noWayIn([data('page.ts'), 'src/styles/main.css'])).toBe(true);
    expect(noWayIn([data('page.ts'), 'package.json'])).toBe(false);
  });
});

describe('the skip switches are safety keys', () => {
  it('turning any skip switch off is the safe direction', () => {
    const skips = Object.entries(RED_TEAM_PROBE_DEFAULTS).filter(([key, value]) => key.startsWith('skip') && typeof value === 'boolean');
    expect(skips.length).toBeGreaterThan(1);
    for (const [key] of skips) expect(SAFE_DIRECTION[`redTeam.${key}`], key).toEqual({ kind: 'safety', safe: 'false' });
  });
});

describe('may the red team be skipped', () => {
  const read = (change = {}) => ({ repo: WE, degraded: false, hasReferralRecord: false, hadSecurityFinding: false, diffScored: true, netBasis: { rev: 'a'.repeat(40), scored: true },
    netChangedFiles: ['blocks/button/button.ts'], netRenameSources: [], ...change });
  const verdict = (change = {}) => ({ verdict: 'accept', lenses: ['correctness', 'security'], findings: [], deferredAdvisory: [], referrals: [], securityRaised: false, ...change });
  const skip = (r = read(), v = verdict(), flags = {}) => redTeamNoWayIn({ repo: WE, read: r, loopPayload: { verdict: v, ...flags } });

  it('yes for a plain change with a quiet security answer', () => {
    expect(skip()).toBe(true);
    expect(skip(read(), verdict({ findings: [{ category: 'correctness/logic', summary: 'x' }] }))).toBe(true);
    expect(skip(read(), verdict({ findings: [{ category: 'correctness/logic', summary: 'x', findingClass: 'live-reproduced', alsoClasses: ['coverage-or-style'],
      classBasis: 'ran it', file: 'blocks/a.ts', line: 3, preventionCaptured: false }] }))).toBe(true);
    expect(redTeamPathsNoWayIn({ repo: WE, read: read() })).toBe(true);
  });

  // Every boolean proof must be explicitly present with its required value. Generate
  // the absent and malformed cases from one field list so neither policy caller drifts.
  const requiredEvidence = [
    ['degraded', false], ['hasReferralRecord', false], ['diffScored', true], ['netBasis.scored', true],
  ];
  it.each(requiredEvidence.flatMap(([field, expected]) => [
    ['absent', undefined], ['undefined', undefined], ['opposite boolean', !expected],
    ['null', null], ['string', String(expected)], ['number', Number(expected)], ['array', []], ['object', {}],
  ].map(([shape, value]) => [field, shape, value])))(
    'never with required evidence %s %s', (field, shape, value) => {
      const evidence = read();
      const [parent, child] = field.split('.');
      const target = child ? evidence[parent] : evidence;
      const key = child ?? parent;
      if (shape === 'absent') delete target[key];
      else target[key] = value;
      expect(skip(evidence)).toBe(false);
      expect(redTeamPathsNoWayIn({ repo: WE, read: evidence })).toBe(false);
    },
  );

  it.each([
    ['a rename out of a listed path', { netRenameSources: ['scripts/guard-bash.mjs'] }],
    ['rename sources missing', { netRenameSources: null }],
    ['a file list that was not read from git', { netBasis: { rev: 'a'.repeat(40), scored: false } }],
    ['a diff that was not read', { diffScored: false }],
    ['a degraded read', { degraded: true }],
    ['a read that does not say whether it is degraded', { degraded: undefined }],
    ['a serious claim referred earlier on this pull request', { hasReferralRecord: true }],
    ['a read that does not say whether a claim was referred', { hasReferralRecord: undefined }],
    ['an empty list', { netChangedFiles: [] }],
    ['another repository in the read', { repo: 'frontier-ui/frontierui' }],
  ])('never with %s', (_name, change) => {
    expect(skip(read(change))).toBe(false);
    expect(redTeamPathsNoWayIn({ repo: WE, read: read(change) })).toBe(false);
  });

  it.each([
    ['a security-seat finding', { findings: [{ category: 'security/injection' }] }],
    ['a bare security-seat finding', { findings: [{ category: 'security' }] }],
    ['a security finding of another seat', { findings: [{ category: 'correctness/Security' }] }],
    ['a finding marked reachable for security', { findings: [{ category: 'correctness/logic', securityReachableToday: true }] }],
    ['a set-aside finding of a security class', { deferredAdvisory: [{ category: 'correctness/logic', findingClass: 'security-reachable-today' }] }],
    ['a finding with a second, security class', { findings: [{ category: 'correctness/logic', findingClass: 'live-reproduced', alsoClasses: ['security-reachable-today'] }] }],
    ['a security finding set aside as advisory', { deferredAdvisory: [{ category: 'security' }] }],
    ['a confirmed serious claim', { referrals: [{ seat: 'judge' }] }],
    ['no security seat', { lenses: ['correctness'] }],
    ['no lens list', { lenses: undefined }],
    // A missing field is no result, never "no harm".
    ['no finding list', { findings: undefined }],
    ['no set-aside list', { deferredAdvisory: undefined }],
    ['no referral list', { referrals: undefined }],
    ['no verdict', { verdict: undefined }],
    ['an empty verdict', { verdict: '' }],
    ['an unknown verdict', { verdict: 'approved' }],
    ['a finding with a blank category', { findings: [{ category: '  ' }] }],
    ['a finding without a category', { findings: [{ summary: 'x' }] }],
    ['an empty finding', { findings: [null] }],
    ['a set-aside finding without a category', { deferredAdvisory: [{ category: '' }] }],
  ])('never after a review with %s', (_name, change) => {
    expect(skip(read(), verdict(change))).toBe(false);
  });

  it.each(['dispatchKind', 'seat'].flatMap(field => [undefined, null, '', ' ', '\t\n', false, true, 0, 7, {}, [], ['red-team']]
    .map(value => [field, value])))('malformed history discriminator %s=%j retains the pass', (field, value) => {
    const row = { dispatchKind: 'review-seat', seat: 'red-team', repo: WE, pr: 7, status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1, [field]: value };
    expect(redTeamBrokePr([row], 7, WE)).toBe(true);
  });

  it('a history row whose pull request number is no positive whole number may be an earlier break', () => {
    const row = { dispatchKind: 'review-seat', seat: 'red-team', repo: WE, status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 };
    for (const pr of [true, false, [8], [], '8', ' 8 ', 8.5, Number.MAX_SAFE_INTEGER + 1, 0, -8, NaN, Infinity, {}, undefined])
      expect(redTeamBrokePr([{ ...row, pr }], 7, WE), JSON.stringify(pr)).toBe(true);
    expect(redTeamBrokePr([{ ...row, pr: 8 }], 7, WE)).toBe(false);
  });

  it('a history row that cannot be read may be an earlier break', () => {
    const row = { dispatchKind: 'review-seat', seat: 'red-team', repo: WE, pr: 7, status: 'ok', findings: [], findingsCount: 0, confirmedMissCount: 1 };
    for (const bad of [null, undefined, 'row', 7, [], { ...row, pr: null }, { ...row, pr: 'x' }, { ...row, repo: 5 }, { ...row, repo: ' ' },
      { ...row, pr: true }, { ...row, pr: false }, { ...row, pr: [8] }, { ...row, pr: [] },
      { ...row, seat: undefined }, { ...row, seat: ' ' }, { ...row, seat: 7 }, { ...row, seat: ['red-team'] },
      { ...row, dispatchKind: undefined }, { ...row, dispatchKind: ' ' }, { ...row, dispatchKind: 7 }, { ...row, dispatchKind: ['review-seat'] }, {},
      // unfinished or failed, with no outcome fields: nothing says it found no break
      { ...row, status: 'error', confirmedMissCount: undefined }, { ...row, status: undefined, confirmedMissCount: undefined }])
      expect(redTeamBrokePr([bad], 7, WE), JSON.stringify(bad)).toBe(true);
    expect(redTeamBrokePr([{ ...row, pr: 8 }, { ...row, repo: 'frontier-ui/frontierui' }, { dispatchKind: 'other' }], 7, WE)).toBe(false);
  });

  // Keep the completion inputs separate so the same assertions also gate the
  // mutation that treats every prior seat as completed. No source file is changed.
  const incompleteHistoryRows = [
    ['failed execution', { status: 'error' }],
    ['unfinished execution', { status: 'running' }],
    ['missing execution status', { status: undefined }],
    ['null execution status', { status: null }],
    ['empty execution status', { status: '' }],
    ['non-string execution status', { status: true }],
    ['failed seat', { seatStatus: 'error' }],
    ['unfinished seat', { seatStatus: 'running' }],
    ['null seat status', { seatStatus: null }],
    ['empty seat status', { seatStatus: '' }],
    ['non-string seat status', { seatStatus: true }],
  ].map(([name, completion]) => [name, {
    dispatchKind: 'review-seat', seat: 'red-team', repo: WE, pr: 7, status: 'ok',
    confirmedMissCount: 0, foldedVerdict: 'accept', findings: [], findingsCount: 0,
    ...completion,
  }]);
  const retainsPass = row => expect(redTeamBrokePr([row], 7, WE)).toBe(true);

  it.each(incompleteHistoryRows)('a history row that cannot be read may be an earlier break: %s', (_name, row) => {
    retainsPass(row);
  });

  it.each(incompleteHistoryRows)('completion mutation gate: %s must catch a bypassed completion predicate', (_name, row) => {
    retainsPass(row);
    const completion = vi.spyOn(redTeamShared, 'completedRedTeamSeat').mockReturnValue(true);
    try {
      expect(redTeamBrokePr([row], 7, WE)).toBe(false);
      expect(() => retainsPass(row)).toThrow();
      expect(completion).toHaveBeenCalledWith(row);
    } finally { completion.mockRestore(); }
  });

  it.each([undefined, 'ok'])('a completed harmless history row with seatStatus=%s permits the skip', seatStatus => {
    expect(redTeamBrokePr([{ dispatchKind: 'review-seat', seat: 'red-team', repo: WE, pr: 7,
      status: 'ok', seatStatus, confirmedMissCount: 0, foldedVerdict: 'accept', findings: [], findingsCount: 0 }], 7, WE)).toBe(false);
  });

  it('never without a finished review, nor where a proof added the pass', () => {
    expect(redTeamNoWayIn({ repo: WE, read: read() })).toBe(false);
    for (const flags of [{ trustedAcceptHead: 'a'.repeat(40) }, { operatorClearedHead: 'a'.repeat(40) }, { carriedFrom: 'b'.repeat(40) }])
      expect(skip(read(), verdict(), flags)).toBe(false);
  });
});

describe('every way in that a change touches', () => {
  const all = (repo, ...paths) => waysIn({ repo, paths, complete: true });
  const none = Object.fromEntries(Object.values(WAY_IDS).map(id => [id, []]));

  it('has one id for each way', () => {
    expect(Object.keys(WAY_IDS)).toEqual([...WAYS_IN]);
    expect(new Set(Object.values(WAY_IDS)).size).toBe(WAYS_IN.length);
  });

  it('names each way with all its paths, also a path behind several of them', () => {
    expect(all(WE, 'src/a.css', 'package.json', '.github/workflows/secret-scan.yml', 'src/useSignIn.ts', 'scripts/a.mjs')).toEqual({
      known: true,
      ways: {
        ...none,
        'sign-in-and-access': ['src/useSignIn.ts'],
        'keys-and-secrets': ['package.json', '.github/workflows/secret-scan.yml'],
        'approve-or-merge': ['.github/workflows/secret-scan.yml', 'scripts/a.mjs'],
        'guard-on-one-of-these': ['.github/workflows/secret-scan.yml'],
      },
    });
  });

  it('names none for a change behind none', () => {
    expect(all(WE, 'src/a.css')).toEqual({ known: true, ways: none });
  });

  it.each([
    ['unknown repository', { repo: 'someone/else', paths: ['a.css'], complete: true }],
    ['unknown repository', { repo: 'constructor', paths: ['a.css'], complete: true }],
    ['unknown repository', undefined],
    ['file list missing or cut off', { repo: WE, paths: ['a.css'], complete: false }],
    ['file list missing or cut off', { repo: WE, paths: ['a.css'] }],
    ['file list missing or cut off', { repo: WE, paths: [], complete: true }],
    ['file list missing or cut off', { repo: WE, paths: 'a.css', complete: true }],
    ['unreadable path', { repo: WE, paths: ['a.css', ''], complete: true }],
    ['unreadable path', { repo: WE, paths: ['scripts/a.mjs', null], complete: true }],
  ])('cannot tell: %s %#', (why, change) => {
    expect(waysIn(change)).toEqual({ known: false, why });
    expect(couldLetSomebodyIn(change).answer).toBe(true);
  });

  it.each(Object.keys(WAY_IN_PATHS))('agrees with couldLetSomebodyIn on every listed path of %s', repo => {
    const paths = [
      ...Object.values(WAY_IN_PATHS[repo]).flat().map(sample),
      ...(NOT_A_WAY_IN[repo] ?? []).flatMap(start => [`${start}a.mjs`, `${start}secret.mjs`, `${start}authGuard.ts`]),
      ...ACCESS_WORDS.map(word => `src/${word}.ts`),
      'src/accessToken.ts', 'src/designToken.ts', 'src/design-tokens.ts', 'src/tokens.css', 'src/useSignIn.ts', 'src/EscapeHtml.ts',
      'src/a.css', 'images/a.png', 'a.txt',
    ];
    const different = paths.filter(path => {
      const said = all(repo, path);
      return couldLetSomebodyIn({ repo, paths: [path], complete: true }).answer !== (!said.known || Object.values(said.ways).some(hits => hits.length > 0));
    });
    expect(different).toEqual([]);
  });
});
