/**
 * Could a fault here let somebody in, and can you name how? Ways in: sign-in or access checks, what can be reached from
 * outside, keys and secrets or what keeps them inside, who may approve or merge, a guard that protects one of these.
 *
 * Operator ruling 2026-12-26 (review.fastUntilRelease20261226): only a change where the answer is yes owes a red
 * team. PURE, and it fails closed: an unknown repository, a missing, empty or cut-off file list and an unreadable
 * path all answer yes.
 *
 * The one list of the paths behind those five ways in, per repository; other texts copy it from here.
 * Matching is `matchesSome` (audit-path.mjs): letter case is ignored, `**` spans folders, a trailing `/` is a whole
 * folder, a listed folder name also counts below another folder, and a path it cannot parse matches everything.
 */
import { matchesSome } from './audit-path.mjs';
import { GUARD_FLOOR } from './protected-path-floor.mjs';

export const WAYS_IN = Object.freeze(['sign-in and access', 'reachable from outside', 'keys and secrets', 'who may approve or merge', 'guards on these']);

/** The same in every repository. */
const EVERYWHERE = {
  'sign-in and access': ['**sign-in**', '**sign-out**', '**signed-out**', '**login**', '**logout**', '**oauth**', '**session-role**',
    // also inside a longer word (`usersignin`); this counts `designing` too, which only costs a reading
    '**signin**', '**signout**', '**signup**', '**sign-up**', '**oidc**', '**saml**', '**rbac**', '**authn**', '**authz**', '**accesscontrol**'],
  // the files a test config loads run like the config itself, guard tests included
  'reachable from outside': ['**wrangler.*', 'worker.js', 'functions/', '**_headers', '**_redirects', '**vite*.config.*', '**vitest.setup.*', '**vitest.shared.*', '**vitest.globalSetup.*'],
  // .gitignore is what keeps the .env files out of the repository
  'keys and secrets': ['**.gitignore', '**.env*', '**.dev.vars*', '**secret**', '**credential**', '**password**', '**api-key**', '**apikey**', '**private-key**', '**privatekey**', '**scrub**', '**redact**',
    // installed packages run beside the keys
    '**package.json', '**package-lock.json', '**npm-shrinkwrap.json', '**pnpm-lock.yaml', '**pnpm-workspace.yaml', '**.npmrc', '**.pnpmfile.cjs', 'patches/'],
  'who may approve or merge': ['.github/', '**release-please*'],
  // the second line is what every agent with push and merge rights is told; the rest are the usual names of a guard
  'guards on these': ['.githooks/', '.husky/', '.claude/', '.codex/', '.agents/', '.cursor/', '.conveyor/', '.gitmodules', '**.gitattributes', '**could-let-somebody-in**',
    '**CLAUDE.md', '**AGENTS.md', '**GEMINI.md', '**.mcp.json', 'docs/agent/', 'agent-memory-src/',
    '**sanitiz**', '**sanitis**', '**escapemarkup**', '**escape-markup**', '**escapehtml**', '**escape-html**', '**htmlescape**', '**html-escape**',
    '**trusted-html**', '**trustedhtml**', '**trusted-type**', '**trustedtype**', '**permission**', '**authoriz**', '**authentic**',
    '**allowlist**', '**allow-list**', '**denylist**', '**deny-list**', '**csrf**', '**xss**', '**content-security**', '**access-control**'],
};
const repository = own => Object.freeze(Object.fromEntries(WAYS_IN.map(way => [way, Object.freeze([...EVERYWHERE[way], ...(own[way] ?? [])])])));

export const WAY_IN_PATHS = Object.freeze({
  'web-everything/web-everything': repository({
    'sign-in and access': ['guard/', 'identity/', 'permissions/'],
    // Everything the deploy job's build loads or runs just before the step that holds its token.
    // A page template can run any code while that build runs, and so can any file it includes, so they belong here for as long as the build and
    // the step with the token share one job. Once deploy.yml has two jobs, that line can go.
    'reachable from outside': ['src/**.njk', 'src/**.html', 'src/**.md', 'src/**.liquid', 'src/_includes/', 'src/_layouts/',
      // The backlog loader reads the reports that cards point to.
      'reports/',
      '.eleventy.js', 'eleventy/', 'blocks/renderers/jsx/', 'src/_data/**.*js', 'src/**.11tydata.*', 'src/**.11ty.*',
      // Plateau's deploy build loads this through Frontier UI's intent resolver.
      'webtraits/intentProfileResolver.ts', '**tsconfig*.json', '**.nvmrc'],
    'keys and secrets': ['PUBLIC-CONTENT.md'],
    // The scripts review, merge, publish and hold the keys. NOT_A_WAY_IN names the few that do none of it.
    // A workflow with a write token runs the last three (update-visual-baselines.yml). It picks its tests by the text
    // tests/visual anywhere in the path.
    'who may approve or merge': ['scripts/', 'schemas/', 'skills-src/', '**playwright*.config.*', '**tests/visual**', 'tests/interaction/serve.mjs'],
    // The guard list, and what decides who gets a red team: the setting, its reader and the rule.
    'guards on these': [...GUARD_FLOOR,
      // what escapes a value itself, or writes text as markup
      'blocks/renderers/', 'blocks/adapters/report/', 'blocks/router/', 'src/assets/js/',
      'scripts/golden-corpus/hook-guard-bash/', 'config/', 'webeverything.config.json', 'scripts/settings/red-team.json', 'scripts/lib/red-team-gate.mjs', 'scripts/lib/red-team-shared.mjs',
      'scripts/lib/review-red-team-policy.mjs', 'scripts/lib/review-red-team-history.mjs','scripts/lib/settings-safe-direction.mjs'],
  }),
  'plateauapp/plateau-app': repository({
    'sign-in and access': ['tools/org-database/', 'src/plateau/standards/', 'src/return-to*', 'src/wip/', 'mocks/api/me*', 'mocks/api/me/',
      // they take live data out of the browser when the sign-in ends
      'src/plateau/data/stored-keys*', 'src/plateau/data/live.ts', 'src/plateau/data/site-stream.ts', 'src/main.ts', 'src/plateau/source.ts', 'src/plateau/shell.ts',
      // it writes the stored sign-in state that the pages read
      'src/plateau/older.ts',
      // the admin gate of the paid Build-now action; the view documents that hide redacted fields
      'src/backlog-view/backlog-view.ts', 'src/backlog-view/queue-view.ts', 'src/plateau/view-docs/',
      // they import a sign-in or access module
      'src/plateau/open-count.ts', 'src/plateau/simulator/from-sent.ts', 'src/plateau/simulator/store.ts', 'tools/explorer/cli.ts',
      'tools/explorer/docsSiteHarness.ts', 'tools/explorer/gateRunner.ts', 'tools/explorer/playwrightDriver.ts', 'tools/explorer/routeSweep.ts',
      'tools/explorer/workbenchHarness.ts'],
    'reachable from outside': ['live-hosted.js', 'wip-relay.js', 'tools/local/', 'src/mock-server/', 'dev/', 'tools/dev-panel/', 'packages/dev-browser/', 'packages/extensions/',
      // The production Vite config loads these before later steps receive secrets on the same runner.
      'src/build-runner/', 'src/explorer-runs/', 'src/backlog-view/', 'tests/fixtures/board-seeds.ts', 'packages/saas/src/web-docs/',
      'src/telemetry/', 'src/graduation/'],
    // what puts the text or the link of a record on the page, and what the local reader runs beside its key
    'guards on these': ['src/plateau/types/', 'src/plateau/data/', 'src/plateau/feed/feed.ts', 'src/explorer-history/',
      // views with an escaper of their own in front of innerHTML
      'src/route-mounts.ts', 'src/platform-manager/', 'src/component-assembler/', 'src/development-guide/', 'packages/saas/src/',
      'packages/core/src/conformance-engine/', 'packages/tooling/src/compatibility-map/'],
    'keys and secrets': ['tools/live-adapters/', 'tools/wip-publisher/', 'src/diagnostics/', 'tools/explorer/authRecipe.ts', 'src/delivery/delivery-validate.ts'],
    'who may approve or merge': ['tools/drain-daemon/', 'scripts/', 'packages/saas/src/profiles/'],
  }),
  'frontier-ui/frontierui': repository({
    'sign-in and access': ['plugs/webidentity/', 'webpolicy/'],
    'reachable from outside': ['embed/', 'tools/maas/', '.eleventy.js', 'tools/component-render/',
      // Plateau's production Vite config imports this plugin and its catalog.
      'tools/intent-resolver/',
      // makes the script that tools/maas/ serves to other sites
      'tools/gen-wrapper/',
      // what the web-everything deploy job builds or bundles from here before the token step: both build:tools
      // entries and the two webtheme folders its token scripts transpile
      'blocks/badge/', 'blocks/card/', 'blocks/tag/', 'blocks/light-leaf/', 'blocks/renderers/component-render/', 'blocks/renderers/data-table/',
      'blocks/renderers/serializeMarkup.ts', 'tools/data-table-build/', 'webtheme/', 'plugs/webtheme/', '**tsconfig*.json', '**.nvmrc',
      // they take messages from another window, worker or server
      'workbench/manifestBridge.ts', 'workbench/mount.ts', 'blocks/draft-persistence/coedit.ts', 'plugs/webrealtime/provider.ts'],
    // reads the keys of the model providers
    'keys and secrets': ['blocks/renderers/upgrader/analyzers/'],
    'who may approve or merge': ['scripts/', 'web-everything.commit', 'packages/auto-update-orchestrator/'],
    'guards on these': ['blocks/content-security/', 'blocks/guard/', 'plugs/webguards/', 'plugs/guardsUnplugged.ts',
      // what a value from data may put into markup or a link
      'plugs/core/attributeSafety.ts', 'plugs/webdirectives/ssr/', 'blocks/breadcrumb/Breadcrumb.ts',
      'plugs/webexpressions/CustomTextNodeRegistry.ts', 'plugs/webvalidation/stripFrameworkMarkup.ts', 'packages/jsx-runtime/',
      'blocks/rich-text-editor/', 'packages/rich-text-editor-slate/', 'blocks/router/', 'blocks/state-view/', 'blocks/app-shell/', 'blocks/button/',
      'blocks/disclosure-nav/', 'blocks/sectioned-nav/', 'blocks/detail-panel/', 'blocks/record-lanes/', 'blocks/record-list/', 'blocks/record-table/',
      'blocks/renderers/pagination/', 'blocks/renderers/audit-timeline/', 'blocks/renderers/decision-trace/', 'blocks/renderers/status-indicator/',
      // they turn text into markup or escape it themselves
      'plugs/webdirectives/', 'plugs/webexpressions/', 'packages/component-compiler/', 'compiler/', 'blocks/renderers/component/', 'blocks/renderers/upgrader/',
      'blocks/resource-loader/', 'blocks/story-canvas/', 'blocks/master-detail/'],
  }),
  'longshoreai/longshore': repository({
    'reachable from outside': ['packages/runner-**', 'packages/executor-**', 'packages/builder/', 'packages/starter/', 'packages/rehearse/', 'packages/workspaces/'],
    'keys and secrets': ['packages/forge-**', 'packages/model-**', 'packages/core/', 'packages/ports/', 'ports/', 'packages/trial/'],
    // Every package, also a new one: they decide on a change, run it, keep secrets out of what is shown, or are loaded by one that does.
    'who may approve or merge': ['scripts/', 'packages/', 'contracts/'],
    'guards on these': ['conformity.policy.json', 'packages/conformity/', 'packages/confine/', 'packages/security-**', 'packages/repo-test/'],
  }),
});

/**
 * Tools run by hand and test data inside `scripts/`: left out of 'who may approve or merge' only, so any other group still wins.
 * A script that check-standards (it runs in the job that packs the npm package), an operation or a service loads never belongs here.
 */
export const NOT_A_WAY_IN = {
  'web-everything/web-everything': ['scripts/golden-corpus/', 'scripts/ci-minutes/', 'scripts/ingest-adapter/'],
  'plateauapp/plateau-app': ['scripts/gen-'],
};

/**
 * Files left out of the question, in one repository (operator ruling 2027-01-02): what only shows pages. Every other file
 * of the same change is still asked. A file is off when it is of a known page kind (`PAGE_FILE`) below `folders`, a style
 * sheet under `src/`, a test below `testsUnder`, or stands in `files`, and nothing keeps it: `stays` (also its own test and
 * what a folder of that name holds), `staysNamed` within the page folders, `staysStartingWith`, tests below `testsStayUnder`, or a file name that is itself
 * behind a way in (`namedButOff` excepted).
 */
export const OFF_THE_LIST = Object.freeze({
  'plateauapp/plateau-app': Object.freeze({
    folders: ['src/plateau/types/', 'src/plateau/data/'],
    // live-policy and live-machines-states guard what may leave the computer, so they stay listed.
    files: ['scripts/live-figures-accepted.json',
      ...['live-machines-list36', 'live-machines-only', 'live-figures-machines-now', 'live-usage-page']
        .map(name => `scripts/${name}.test.mjs`)],
    // Lower case: a path and its co-named test are held against these whatever their letter case.
    // figures, format and things-store clear live data; stored-requests tests stored-keys under a different name.
    stays: [...['live.ts', 'site-stream.ts', 'sign-in.ts', 'sign-out.ts', 'unsent.ts', 'dom.ts', 'closed-links.ts',
      'figures.ts', 'format.ts', 'things-store.ts', 'stored-requests.test.ts', 'text-only.test.ts', 'dom-links.test.ts']
      .map(name => `src/plateau/data/${name}`),
    // The last two also test code that sends data.
    ...['feed/standard/schema.json', 'off-pages.test.ts', 'private-pages.test.ts', 'reviews/open.test.ts',
      'capacity/capacity.test.ts'].map(name => `src/plateau/types/${name}`)],
    // These modules also remove switched-off live records. Keep their names at any depth
    // in either page tree, including co-named tests and modules split into folders.
    staysNamed: ['data-screen', 'watch', 'detail', 'past'],
    // the reports load pictures from outside
    staysStartingWith: ['src/plateau/data/stored-keys', 'src/plateau/types/brief/report'],
    // Tests elsewhere under src/ guard servers, sign-in and older pages that write markup.
    testsUnder: 'src/plateau/',
    testsStayUnder: ['src/plateau/view-docs/', 'src/plateau/standards/'],
    namedButOff: ['src/plateau/data/role-words.ts', 'src/plateau/data/whole-session.ts',
      ...['capacity/roles.ts', 'context/session.test.ts', 'reviews/unknown-role.test.ts', 'sessions/sessions.test.ts']
        .map(name => `src/plateau/types/${name}`)],
  }),
});

/**
 * The plain names of an access check, in every repository: a file or folder name that holds one as a whole word
 * (`auth.ts`, `session/`, `api-token.mjs`, `authGuard.ts`), including plurals. The short names count only as a whole part
 * (`sso` is not found in `lossofocus`). `_` counts as `-`, and the uncut name is tried too (`middleWare.ts`). Only explicitly named design tokens
 * and `tokens.css` are colour/size exceptions; a generic `tokens.ts` or `sessions/` retains the pass.
 */
export const ACCESS_WORDS = Object.freeze(['auth', 'session', 'token', 'middleware',
  'jwt', 'cookie', 'cors', 'csp', 'acl', 'role', 'passkey', 'webauthn',
  'sso', 'mfa', 'otp', 'admin', 'log-in', 'log-out']);
const SPECIAL = {
  // A design token is a colour or a size, not a key.
  token: '(?<!design[_-])(?!tokens\\.css$)tokens?',
  admin: 'admin(?:s|istrators?|istration)?',
};
const ACCESS_WORD = new RegExp(`(^|[/._-])(${ACCESS_WORDS.map(word => SPECIAL[word] ?? `${word}s?`).join('|')})([/._-]|$)`, 'i');
// `accessToken.ts` reads as `access-token.ts`, `useSignIn.ts` as `use-sign-in.ts`.
const splitWords = path => path.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2');

// The path as written and cut into words, each also with `_` read as `-`.
const spellings = path => [...new Set([path, splitWords(path)].flatMap(form => [form, form.replaceAll('_', '-')]))];

const yes = reason => ({ answer: true, reason });

// The first way in that a readable path is behind, as a reason, or null.
function behind(repo, path) {
  const listed = WAY_IN_PATHS[repo], out = NOT_A_WAY_IN[repo] ?? [];
  const way = WAYS_IN.find(w => matchesSome(path, listed[w]) && !(w === 'who may approve or merge' && out.some(start => path.startsWith(start))));
  if (way) return `${way}: ${path}`;
  const forms = spellings(path);
  if (forms.some(form => ACCESS_WORD.test(form))) return `sign-in and access: ${path}`;
  const respelled = WAYS_IN.find(w => forms.slice(1).some(form => matchesSome(form, EVERYWHERE[w])));
  return respelled ? `${respelled}: ${path}` : null;
}

// Only a path in its plain form can be off: no empty, `.` or `..` part, no backslash, quote, blank or line number.
const PLAIN_PATH = /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/;

// What a page is made of. Any other ending can be a program of its own, so it stays. `.d.mts` holds types only.
const PAGE_FILE = /(?:\.d\.mts|(?<!\.d)\.ts|\.css|\.json|\.md)$/;

function isOff(repo, path) {
  if (!Object.hasOwn(OFF_THE_LIST, repo) || !PLAIN_PATH.test(path)) return false;
  const off = OFF_THE_LIST[repo], lower = path.toLowerCase();
  if (off.folders.some(folder => lower.startsWith(folder)) && lower.split('/').some(part =>
    off.staysNamed.some(name => [name, `${name}.ts`, `${name}.test.ts`].includes(part)))) return false;
  if (off.stays.some(name => [name, name.replace(/\.ts$/, '.test.ts')].includes(lower) || lower.startsWith(name.replace(/\.ts$/, '/')))
    || off.staysStartingWith.some(start => lower.startsWith(start))) return false;
  const covered = off.files.includes(path) || (path.startsWith('src/') && path.endsWith('.css'))
    || (PAGE_FILE.test(path) && off.folders.some(folder => path.startsWith(folder)))
    || (path.startsWith(off.testsUnder) && path.endsWith('.test.ts') && !off.testsStayUnder.some(folder => lower.startsWith(folder)));
  // The file name is asked alone, so a word in a folder name does not count.
  return covered && (off.namedButOff.includes(path) || !behind(repo, path.slice(path.lastIndexOf('/') + 1)));
}

/**
 * @param {{repo: string, paths: string[], complete: boolean}} change - `paths` holds every changed file AND the old
 *   name of every renamed or copied one; `complete` is true only when the caller knows the list was not cut off.
 * @returns {{answer: boolean, reason: string}}
 */
export function couldLetSomebodyIn({ repo, paths, complete } = {}) {
  if (typeof repo !== 'string' || !Object.hasOwn(WAY_IN_PATHS, repo)) return yes('unknown repository');
  if (complete !== true || !Array.isArray(paths) || !paths.length) return yes('file list missing or cut off');
  for (const path of paths) {
    // With no pattern at all, only a path that cannot be parsed matches.
    if (matchesSome(path, [])) return yes('unreadable path');
    const reason = !isOff(repo, path) && behind(repo, path);
    if (reason) return yes(reason);
  }
  return { answer: false, reason: 'no path is behind one of the five ways in' };
}

/** A fixed id for each way in, for a record or a policy that names them. */
export const WAY_IDS = Object.freeze({
  'sign-in and access': 'sign-in-and-access',
  'reachable from outside': 'reachable-from-outside',
  'keys and secrets': 'keys-and-secrets',
  'who may approve or merge': 'approve-or-merge',
  'guards on these': 'guard-on-one-of-these',
});

/**
 * The same question, answered for a record: every way that the change touches, each with all its paths, in the order
 * given. `couldLetSomebodyIn` stops at the first and stays the one that decides. Where it says yes because it cannot
 * tell, `known` is false, `why` says so and no way is named; a reader takes that as yes.
 *
 * @param {{repo: string, paths: string[], complete: boolean}} change - as for `couldLetSomebodyIn`
 * @returns {{known: true, ways: Record<string, string[]>} | {known: false, why: string}}
 */
export function waysIn({ repo, paths, complete } = {}) {
  if (typeof repo !== 'string' || !Object.hasOwn(WAY_IN_PATHS, repo)) return { known: false, why: 'unknown repository' };
  if (complete !== true || !Array.isArray(paths) || !paths.length) return { known: false, why: 'file list missing or cut off' };
  if (paths.some(path => matchesSome(path, []))) return { known: false, why: 'unreadable path' };
  const listed = WAY_IN_PATHS[repo], out = NOT_A_WAY_IN[repo] ?? [];
  const touches = (way, path) => {
    if (isOff(repo, path)) return false;
    if (matchesSome(path, listed[way]) && !(way === 'who may approve or merge' && out.some(start => path.startsWith(start)))) return true;
    const forms = spellings(path);
    return (way === 'sign-in and access' && forms.some(form => ACCESS_WORD.test(form))) || forms.slice(1).some(form => matchesSome(form, EVERYWHERE[way]));
  };
  return { known: true, ways: Object.fromEntries(WAYS_IN.map(way => [WAY_IDS[way], paths.filter(path => touches(way, path))])) };
}
