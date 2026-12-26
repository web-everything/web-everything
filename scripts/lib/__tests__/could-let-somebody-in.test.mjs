// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { matchesSome } from '../audit-path.mjs';
import { RED_TEAM_PROBE_DEFAULTS } from '../red-team-gate.mjs';
import { SAFE_DIRECTION } from '../settings-safe-direction.mjs';
import { WAYS_IN, WAY_IN_PATHS, couldLetSomebodyIn } from '../could-let-somebody-in.mjs';
import { redTeamNoWayIn, redTeamPathsNoWayIn } from '../review-red-team-policy.mjs';

const WE = 'web-everything/web-everything';
const ask = (repo, ...paths) => couldLetSomebodyIn({ repo, paths, complete: true });
// One real-looking path for a glob: `**` becomes two folders deep, `*` a letter, a trailing `/` gets a file.
const sample = glob => `${glob.replace(/\*\*/g, 'a/b').replace(/\*/g, 'c')}${glob.endsWith('/') ? 'file.mjs' : ''}`;

describe('could a fault here let somebody in', () => {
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
      'scripts/lib/red-team-gate.mjs', 'scripts/lib/review-red-team-policy.mjs', 'scripts/lib/settings-safe-direction.mjs'];
    for (const path of own) {
      expect(ask(WE, 'blocks/a.ts', path)).toMatchObject({ answer: true });
      // Named in their own group too, so no exception inside scripts/ can ever let them out.
      expect(matchesSome(path, WAY_IN_PATHS[WE]['guards on these']), path).toBe(true);
    }
  });

  it.each([
    [WE, 'blocks/button/button.ts'], [WE, 'src/_includes/card.njk'], [WE, 'src/_data/blocks/button.json'], [WE, 'scripts/gen-wrapper/cli.mjs'],
    ['plateauapp/plateau-app', 'src/plateau/views/board.ts'], ['plateauapp/plateau-app', 'src/styles/main.css'],
    ['frontier-ui/frontierui', 'blocks/button/Button.ts'], ['longshoreai/longshore', 'packages/operator-feed/src/index.mjs'],
  ])('a plain change answers no: %s %s', (repo, path) => {
    expect(ask(repo, path)).toMatchObject({ answer: false });
  });

  it.each([
    [WE, 'scripts/lib/could-let-somebody-in.mjs'], [WE, 'scripts/settings/red-team.json'], [WE, 'scripts/lib/review-red-team-policy.mjs'],
    [WE, 'scripts/gen-wrapper/secret-map.mjs'], // an exception of one row never beats another row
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
    ['longshoreai/longshore', 'packages/drain/src/index.mjs'], ['frontier-ui/frontierui', 'packages/vite-plugin/package.json'],
    [WE, 'vitest.setup.ts'], [WE, 'vitest.shared.ts'], [WE, 'vitest.globalSetup.mjs'],
    ['frontier-ui/frontierui', 'blocks/badge/Badge.ts'], ['frontier-ui/frontierui', 'blocks/card/Card.ts'], ['frontier-ui/frontierui', 'blocks/tag/Tag.ts'],
    ['frontier-ui/frontierui', 'blocks/light-leaf/pieces.ts'], ['frontier-ui/frontierui', 'blocks/renderers/component-render/buildHarness.ts'],
    ['frontier-ui/frontierui', 'blocks/renderers/serializeMarkup.ts'], ['longshoreai/longshore', 'packages/trial/src/drive.mjs'],
    ...Object.keys(WAY_IN_PATHS).flatMap(repo => ['CLAUDE.md', 'AGENTS.md', 'docs/agent/platform-decisions.md', 'agent-memory-src/note.md'].map(path => [repo, path])),
  ])('a known way in answers yes: %s %s', (repo, path) => {
    expect(ask(repo, path)).toMatchObject({ answer: true });
  });

  it('every relative import and setup file of the root test config answers yes', () => {
    const config = readFileSync(new URL('../../../vitest.config.ts', import.meta.url), 'utf8');
    const loaded = [...new Set([...config.matchAll(/(?:from |['"`])['"]?(\.\/[\w./-]+)['"]/g)].map(m => m[1].slice(2)))]
      .filter(path => /^(vitest\.|scripts\/)/.test(path));
    expect(loaded).toEqual(expect.arrayContaining(['vitest.shared', 'vitest.setup.ts', 'vitest.globalSetup.mjs', 'scripts/test-cache/trace-setup.mjs']));
    for (const path of loaded) expect(ask(WE, /\.(ts|mjs)$/.test(path) ? path : `${path}.ts`), path).toMatchObject({ answer: true });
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

describe('the skip switches are safety keys', () => {
  it('turning any skip switch off is the safe direction', () => {
    const skips = Object.entries(RED_TEAM_PROBE_DEFAULTS).filter(([key, value]) => key.startsWith('skip') && typeof value === 'boolean');
    expect(skips.length).toBeGreaterThan(1);
    for (const [key] of skips) expect(SAFE_DIRECTION[`redTeam.${key}`], key).toEqual({ kind: 'safety', safe: 'false' });
  });
});

describe('may the red team be skipped', () => {
  const read = (change = {}) => ({ repo: WE, degraded: false, hasReferralRecord: false, diffScored: true, netBasis: { rev: 'a'.repeat(40), scored: true },
    netChangedFiles: ['blocks/button/button.ts'], netRenameSources: [], ...change });
  const verdict = (change = {}) => ({ verdict: 'accept', lenses: ['correctness', 'security'], findings: [], deferredAdvisory: [], referrals: [], ...change });
  const skip = (r = read(), v = verdict(), flags = {}) => redTeamNoWayIn({ repo: WE, read: r, loopPayload: { verdict: v, ...flags } });

  it('yes for a plain change with a quiet security answer', () => {
    expect(skip()).toBe(true);
    expect(skip(read(), verdict({ findings: [{ category: 'correctness/logic', summary: 'x' }] }))).toBe(true);
    expect(skip(read(), verdict({ findings: [{ category: 'correctness/logic', summary: 'x', findingClass: 'live-reproduced', alsoClasses: ['coverage-or-style'],
      classBasis: 'ran it', file: 'blocks/a.ts', line: 3, preventionCaptured: false }] }))).toBe(true);
    expect(redTeamPathsNoWayIn({ repo: WE, read: read() })).toBe(true);
  });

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
    ['a finding without a category', { findings: [{ summary: 'x' }] }],
    ['an empty finding', { findings: [null] }],
    ['a set-aside finding without a category', { deferredAdvisory: [{ category: '' }] }],
  ])('never after a review with %s', (_name, change) => {
    expect(skip(read(), verdict(change))).toBe(false);
  });

  it('never without a finished review, nor where a proof added the pass', () => {
    expect(redTeamNoWayIn({ repo: WE, read: read() })).toBe(false);
    for (const flags of [{ trustedAcceptHead: 'a'.repeat(40) }, { operatorClearedHead: 'a'.repeat(40) }, { carriedFrom: 'b'.repeat(40) }])
      expect(skip(read(), verdict(), flags)).toBe(false);
  });
});
