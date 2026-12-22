import { describe, expect, it, vi } from 'vitest';
// All policy/identity IO is supplied by this fixture, including import-time callers.
vi.mock('../settings-files.mjs', async load => ({ ...await load(), readSettings: () => ({}) }));
vi.mock('../policy-cascade.mjs', async load => ({ ...await load(),
  readPlatformPreferences: () => ({ prefs: {}, errors: [] }), platformPreference: () => undefined }));
vi.mock('../github-app-identity.mjs', async load => ({ ...await load(), readBotLogins: () => ['fixture-bot'] }));
import { nonStrictPrivate, readCompletePrFiles, reviewAfterLand, resolveReviewAfterLandSetting } from '../review-after-land.mjs';
import predicateSource from '../review-after-land.mjs?raw';

const head = 'a'.repeat(40), base = 'b'.repeat(40), older = 'c'.repeat(40);
const repo = 'frontier-ui/frontierui', now = Date.parse('2026-12-22T00:00:00Z');
const setting = { mode: 'on', until: '2027-01-03T23:59:00-05:00' };
const pr = () => ({ number: 70, headRefOid: head, state: 'OPEN', labels: [{ name: 'review:pending' }] });
const metadata = (over = {}) => ({ state: 'open', head: { sha: head }, changed_files: 1,
  base: { ref: 'main', sha: base, repo: { full_name: repo, default_branch: 'main' } }, ...over });
const proof = (paths = ['blocks/button/button.ts'], over = {}) => ({ repo, paths, count: paths.length,
  headSha: head, baseRef: 'main', defaultBranch: 'main', baseSha: base, ...over });
const holds = (comments = [], refusals = []) => ({ refusals, verdicts: { complete: true, comments } });
const judge = (over = {}) => reviewAfterLand({ repo, pr: pr(), holds: holds(), evidence: proof(), setting, now, ...over });
const comment = (body, index = 1, login = 'fixture-bot') => ({ id: `IC_${index}`, body, author: { login },
  createdAt: `2026-12-21T20:00:0${index}Z` });
const changes = () => comment('🔁 review — changes requested\n\nRecorded by reviewer via review-pr.mjs.');
const accept = (login = 'fixture-bot') => comment(`✅ review — accepted\n\n<!-- reviewed-sha: ${head} -->`, 2, login);
const red = (rev = head, broken = false, index = 1) => comment([
  `<!-- we:red-team-advisory pr=70 rev=${rev} -->`,
  ...(broken ? ['1. [**confirmed**] (edge-case, broken) `src/app.ts:1` — breaks']
    : ['The red team tried to break this change and reported nothing.']),
  `Advisory only: fixture · recorded verdict \`${broken ? 'changes' : 'accept'}\`.`,
].join('\n'), index);

describe('review after land, P1 T1-T9', () => {
  it.each([[repo, 'blocks/button/button.ts'], ['plateauapp/plateau-app', 'src/app.ts']])('T1 skips plain files in %s', (slug, path) => {
    expect(judge({ repo: slug, evidence: proof([path], { repo: slug }) })).toMatchObject({ skip: true });
  });
  it.each(['.githooks/pre-push', '.claude/settings.json', '.github/workflows/ci.yml', 'scripts/guard-bash.mjs',
    '.env.local', 'config/secrets/x.json', 'certs/a.pem', 'CODEOWNERS', 'AGENTS.md',
    'tools/wip-publisher/daemon.plist', 'daemon.plist', 'wrangler.toml', 'nested/wrangler.toml'])('T2 refuses strict %s', path => {
    expect(judge({ evidence: proof([path]) })).toMatchObject({ skip: false, strictFiles: [path] });
  });
  it('T2 passes prefixed paths to critical-work for the plateau drain daemon', () => {
    expect(judge({ repo: 'plateauapp/plateau-app', evidence: proof(['tools/drain-daemon/daemon.mjs'],
      { repo: 'plateauapp/plateau-app' }) }).skip).toBe(false);
  });
  it('T3 refuses one strict path among forty plain paths', () => {
    expect(judge({ evidence: proof([...Array.from({ length: 40 }, (_, n) => `src/file${n}.ts`), '.githooks/pre-push']) }))
      .toMatchObject({ skip: false, strictFiles: ['.githooks/pre-push'] });
  });
  const read = ({ first = metadata(), second = first, rows = [{ filename: 'src/app.ts' }], fail } = {}) => {
    let reads = 0;
    const exec = vi.fn(args => {
      const route = args.find(s => typeof s === 'string' && s.startsWith('repos/'));
      if (fail) throw Error(fail);
      return route.endsWith('/files') ? rows.map(r => JSON.stringify(r)).join('\n') : JSON.stringify(reads++ ? second : first);
    });
    return { evidence: readCompletePrFiles({ repo, pr: 70, headSha: head, exec }), exec };
  };
  it('T3 preserves old rename names and checks bounded GET pagination', () => {
    const { evidence, exec } = read({ rows: [{ filename: 'src/plain.ts', previous_filename: '.githooks/pre-push' }] });
    expect(evidence.paths).toEqual(['src/plain.ts', '.githooks/pre-push']);
    expect(judge({ evidence }).skip).toBe(false);
    expect(exec.mock.calls).toHaveLength(3);
    expect(exec.mock.calls[1][0]).toEqual(expect.arrayContaining(['--paginate', '--method', 'GET']));
    for (const [, options] of exec.mock.calls) expect(options).toMatchObject({ timeout: 60_000, maxBuffer: expect.any(Number) });
  });
  it.each([
    ['100/101', 101, Array.from({ length: 100 }, (_, n) => ({ filename: `src/${n}.ts` }))],
    ['3000/3001', 3001, Array.from({ length: 3000 }, (_, n) => ({ filename: `src/${n}.ts` }))],
    ['duplicates', 2, [{ filename: 'src/a.ts' }, { filename: 'src/a.ts' }]], ['zero', 0, []],
    ['malformed', 1, [{}]], ['bad old name', 1, [{ filename: 'src/a.ts', previous_filename: 4 }]],
  ])('T4 fails closed on %s; retry next pass using ordinary review', (_name, count, rows) => {
    const { evidence } = read({ first: metadata({ changed_files: count }), rows });
    expect(evidence.error).toBeTruthy(); expect(judge({ evidence }).skip).toBe(false);
  });
  it.each(['page two failed', 'ETIMEDOUT', 'malformed JSON'])('T4 refuses thrown read: %s', fail => {
    expect(judge({ evidence: read({ fail }).evidence }).skip).toBe(false);
  });
  it('T4 does not use the PR list files field as completeness proof', () => {
    expect(judge({ evidence: undefined, pr: { ...pr(), files: [{ path: 'src/plain.ts' }] } }).skip).toBe(false);
    const exec = vi.fn(args => args.includes('--paginate') ? '{bad json' : JSON.stringify(metadata()));
    expect(readCompletePrFiles({ repo, pr: 70, headSha: head, exec }).error).toBeTruthy();
  });
  it('T4 a later paginated read failure never returns partial paths', () => {
    const exec = vi.fn(args => {
      if (args.includes('--paginate')) throw Error('page two failed');
      return JSON.stringify(metadata());
    });
    expect(readCompletePrFiles({ repo, pr: 70, headSha: head, exec }).error).toContain('page two failed');
    expect(exec).toHaveBeenCalledTimes(2);
  });
  it.each(['web-everything/web-everything', 'longshore', 'unknown/repo', ''])('T5 never qualifies %s', slug => {
    expect(judge({ repo: slug }).skip).toBe(false);
  });
  it.each(['review:human', 'review:held-mechanical', 'review:changes', 'red-team:blocked', 'hold:fix'])('T6 label %s holds', name => {
    expect(judge({ pr: { ...pr(), labels: [{ name }] } }).skip).toBe(false);
  });
  it('T6 unreadable labels hold; red-team:pending alone does not', () => {
    for (const labels of [null, undefined, {}, [null], [{}]]) expect(judge({ pr: { ...pr(), labels } }).skip).toBe(false);
    expect(judge({ pr: { ...pr(), labels: ['red-team:pending'] } }).skip).toBe(true);
  });
  it.each(['exit-ruling-hold', 'exit-ruling-state', 'review-referrals-pending', 'stood-down', 'ruling-dispute',
    'fix-claimed', 'live-process', 'future-hold'])('T6 fails closed on refusal %s', kind => {
    expect(judge({ holds: holds([], [{ kind }]) }).skip).toBe(false);
  });
  it.each(['nothing-owed', 'already-reviewed-head', 'draft', 'owed-ci-rerun'])('T6 permits refusal %s', kind => {
    expect(judge({ holds: holds([], [{ kind }]) }).skip).toBe(true);
  });
  it('T6 requires readable complete plan refusals and thread evidence', () => {
    for (const h of [undefined, {}, { ...holds(), refusals: undefined }, { ...holds(), deferred: true },
      { ...holds(), verdicts: { complete: false, comments: [] } }, { ...holds(), verdicts: {} }]) expect(judge({ holds: h }).skip).toBe(false);
  });
  it('T6 lost send-back labels hold across heads until a later trusted accept', () => {
    expect(judge({ holds: holds([changes()]) }).skip).toBe(false);
    expect(judge({ holds: holds([changes(), accept()]) }).skip).toBe(true);
    expect(judge({ holds: holds([changes(), accept('outsider')]) }).skip).toBe(false);
    expect(judge({ pr: { ...pr(), headRefOid: older }, evidence: proof(undefined, { headSha: older }), holds: holds([changes()]) }).skip).toBe(false);
  });
  it('T6 newest complete trusted red-team result on any head decides', () => {
    expect(judge().skip).toBe(true);
    expect(judge({ holds: holds([red()]) }).skip).toBe(true);
    expect(judge({ holds: holds([red(head, true)]) }).skip).toBe(false);
    expect(judge({ holds: holds([red(older, true)]) }).skip).toBe(false);
    expect(judge({ holds: holds([red(older, true), red(head, false, 2)]) }).skip).toBe(true);
    expect(judge({ holds: holds([red(older)]) }).skip).toBe(true);
    expect(judge({ holds: holds([comment(`<!-- we:red-team-advisory pr=70 rev=${head} -->\nRed team not required on this head: fixture policy.`)]) }).skip).toBe(true);
    expect(judge({ holds: holds([comment('<!-- we:red-team-advisory pr=70 rev=garbled -->')]) }).skip).toBe(false);
    expect(judge({ holds: holds([comment(`<!-- we:red-team-advisory pr=70 rev=${head} -->`)]) }).skip).toBe(false);
  });
  it('T6 a policy-clear cannot bury a confirmed break without a later completed pass', () => {
    const policy = comment(`<!-- we:red-team-advisory pr=70 rev=${head} -->\nRed team not required on this head: fixture policy.`, 2);
    expect(judge({ holds: holds([red(older, true), policy]) }).skip).toBe(false);
  });
  it('T6 oversized thread or refusal evidence retains pre-merge review for operator inspection', () => {
    expect(judge({ holds: holds([], Array.from({ length: 1001 }, () => ({ kind: 'nothing-owed' }))) }).skip).toBe(false);
    const comments = Array.from({ length: 1001 }, (_, i) => ({ ...comment('ordinary discussion'), id: `IC_${i}`,
      createdAt: new Date(now + i * 1000).toISOString() }));
    expect(judge({ holds: holds(comments) }).skip).toBe(false);
  });
  it('T7 refuses impossible calendar dates instead of normalizing them into permission', () => {
    expect(judge({ setting: { mode: 'on', until: '2027-02-31T00:00:00Z' } }).skip).toBe(false);
  });
  it.each([undefined, { mode: 'off' }, { mode: 'on' }, { mode: 'on', until: 'bad' },
    { mode: 'on', until: '2027-01-03T23:59:00' }, { mode: 'on', until: '2026-12-22T00:00:00Z' },
    { mode: 'on', until: '2026-12-21T23:59:00Z' }])('T7 expires or refuses setting %j', value => {
    expect(judge({ setting: value }).skip).toBe(false);
  });
  it('T7 resolves each pass, logs provenance, and the environment can only tighten', () => {
    const log = vi.fn();
    const resolve = (over = {}) => resolveReviewAfterLandSetting({ env: {}, now, log,
      readPlatform: () => ({ prefs: { reviewAfterLand: setting }, errors: [] }), ...over });
    expect(resolve()).toMatchObject({ mode: 'on', source: 'platform' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('review-after-land=on until=2027-01-03T23:59:00-05:00 (platform)'));
    expect(resolve({ env: { WE_REVIEW_AFTER_LAND: 'off' } }).mode).toBe('off');
    expect(resolve({ tool: { mode: 'off' }, env: { WE_REVIEW_AFTER_LAND: 'on' } }).mode).toBe('off');
    expect(resolve({ readPlatform: () => { throw Error('unreadable'); } }).mode).toBe('off');
    expect(resolve({ readPlatform: () => ({ prefs: { reviewAfterLand: setting }, errors: ['unreadable'] }) }).mode).toBe('off');
    expect(resolve({ readPlatform: () => ({ prefs: {}, errors: [] }) }).mode).toBe('off');
  });
  it.each([
    { head: { sha: older } }, { state: 'closed' }, { changed_files: 2 },
    ...['lane/topic', '', null].map(ref => ({ base: { ...metadata().base, ref } })),
    { base: { ...metadata().base, sha: older } }, { base: { ...metadata().base, sha: 'short' } },
    { base: { ...metadata().base, repo: { full_name: repo } } },
    { base: { ...metadata().base, repo: { full_name: 'other/repo', default_branch: 'main' } } },
  ])('T8 refuses head/base/count/state changes: %j', over => {
    expect(read({ second: metadata(over) }).evidence.error).toBeTruthy();
  });
  it('T8 refuses a stacked base including both retarget directions', () => {
    const lane = metadata({ base: { ...metadata().base, ref: 'lane/strict-parent' } });
    for (const [first, second] of [[lane, lane], [lane, metadata()], [metadata(), lane]]) {
      expect(read({ first, second }).evidence.error).toBeTruthy();
    }
    expect(judge({ pr: { ...pr(), headRefOid: 'short' } }).skip).toBe(false);
    expect(judge({ pr: { ...pr(), state: 'CLOSED' } }).skip).toBe(false);
  });
  it('T9 never remembers files across pushes', () => {
    for (const [sha, path, skip] of [[head, 'src/app.ts', true], [older, '.githooks/pre-push', false], [base, 'src/app.ts', true]]) {
      expect(judge({ pr: { ...pr(), headRefOid: sha }, evidence: proof([path], { headSha: sha }) }).skip).toBe(skip);
    }
  });
  it('class half has no setting, clock or hold dependency', () => {
    expect(nonStrictPrivate({ repo, pr: { ...pr(), labels: ['review:human'] }, evidence: proof() }).nonStrict).toBe(true);
    expect(nonStrictPrivate({ repo, pr: pr(), evidence: { error: 'incomplete' } }).nonStrict).toBe(false);
  });
  it('imports all three shared classifiers and defines no string glob of its own', () => {
    for (const name of ['critical-work.mjs', 'review-escalation.mjs', 'protected-path-floor.mjs']) expect(predicateSource).toContain(`from './${name}'`);
    expect(predicateSource).not.toMatch(/['"][^'"\n]*\*[^'"\n]*['"]/);
  });
});
