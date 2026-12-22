import { afterEach, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import manifestSource from '../../../rulesets/main-bypass-set.json?raw';
import mergeSource from '../../../rulesets/main-required-checks.merge-queue.json?raw';
import rollbackSource from '../../../rulesets/main-required-checks.rollback.json?raw';
import portSource from '../bypass-review.mjs?raw';
import adapterSource from '../github/bypass-review.mjs?raw';
import cliSource from '../../../operations/forge-bypass-review.mjs?raw';

const BASE = 'https://everstandards.dev/ship';
const AT = '2026-12-13T17:00:00.000Z';
const RULED = {
  owner: 'web-everything', repo: 'web-everything', branch: 'main',
  rulings: ['repos.mainBypassActors', 'delivery.forceMergeToUnblock', 'delivery.forceMergeProtocol'],
  rulesets: [
    { id: 24883772, name: 'main: required checks', source_type: 'Repository', bypass_actors: [
      { actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'pull_request' }], ruling: 'repos.mainBypassActors' },
    { id: 24930207, name: 'web-everything main: pinned CI workflows', source_type: 'Organization', bypass_actors: [
      { actor_type: 'OrganizationAdmin', bypass_mode: 'pull_request' }], ruling: 'repos.mainBypassActors' },
  ],
};
const clone = x => JSON.parse(JSON.stringify(x));
const hash = x => createHash('sha256').update(x).digest('hex');
const canonical = x => JSON.stringify(x, (_, v) => v && !Array.isArray(v) && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
const roots = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
function snapshot(files) {
  const root = mkdtempSync(join(tmpdir(), 'bypass-snapshot-')); roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text);
  }
  return root;
}
function checkRuled(manifest, mirrors) {
  expect(manifest).toEqual(RULED);
  for (const mirror of mirrors) expect(mirror.bypass_actors).toEqual(RULED.rulesets[0].bypass_actors);
}
const shape = (x, required, allowed = required) => {
  expect(x).toBeTruthy(); expect(typeof x).toBe('object');
  for (const key of required) expect(x).toHaveProperty(key);
  for (const key of Object.keys(x)) expect(allowed).toContain(key);
};
const uri = x => expect(x).toMatch(/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/);
const instant = x => {
  expect(x).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/);
  expect(Number.isFinite(Date.parse(x))).toBe(true);
};
const pin = x => { shape(x, ['uri', 'digest']); uri(x.uri); shape(x.digest, ['sha256']); expect(x.digest.sha256).toMatch(/^[0-9a-f]{64}$/); };
function conformsV012(record) {
  pin(record.manifest); instant(record.at);
  for (const c of record.committedRulesets) {
    shape(c, ['rulesetType', 'id', 'target', 'source', 'bypassActors']);
    expect(c.rulesetType).toBe(`${BASE}/forge-adapter/committed-ruleset/v0.1`); uri(c.id); pin(c.source);
    expect(typeof c.target).toBe('string'); expect(c.target.length).toBeGreaterThan(0); expect(Array.isArray(c.bypassActors)).toBe(true);
    for (const a of c.bypassActors) {
      shape(a, ['actor', 'ruling']); uri(a.actor); shape(a.ruling, ['key'], ['key', 'record']);
      expect(typeof a.ruling.key).toBe('string'); expect(a.ruling.key.length).toBeGreaterThan(0);
      if (a.ruling.record) pin(a.ruling.record);
    }
  }
  for (const r of record.reviews) {
    shape(r, ['reviewType', 'id', 'committed', 'live', 'outcome', 'findings', 'at']);
    expect(r.reviewType).toBe(`${BASE}/forge-adapter/bypass-review/v0.1`); uri(r.id); pin(r.committed); instant(r.at);
    shape(r.live, ['state', 'observedAt'], ['state', 'observedAt', 'actors', 'observation']);
    expect(['read', 'unreadable']).toContain(r.live.state); instant(r.live.observedAt);
    expect(Object.hasOwn(r.live, 'actors')).toBe(r.live.state === 'read');
    if (r.live.state === 'read') { expect(Array.isArray(r.live.actors)).toBe(true); r.live.actors.forEach(uri); }
    if (r.live.observation) pin(r.live.observation);
    expect(['match', 'diverged', 'unknown']).toContain(r.outcome); expect(Array.isArray(r.findings)).toBe(true);
    for (const f of r.findings) { shape(f, ['actor', 'kind']); uri(f.actor); expect(['live-only', 'committed-only']).toContain(f.kind); }
  }
}
function coreRule(c, r) {
  expect(r.committed).toEqual({ uri: c.id, digest: { sha256: hash(canonical(c)) } });
  if (r.live.state !== 'read') { expect(r.outcome).toBe('unknown'); return; }
  const committed = c.bypassActors.map(a => a.actor), live = r.live.actors;
  const want = [...live.filter(a => !committed.includes(a)).map(actor => ({ actor, kind: 'live-only' })),
    ...committed.filter(a => !live.includes(a)).map(actor => ({ actor, kind: 'committed-only' }))];
  expect(r.findings).toEqual(want); expect(r.outcome).toBe(want.length ? 'diverged' : 'match');
}
async function scenario({ manifest = clone(RULED), discovery, bodies = {}, response } = {}) {
  const { validateManifest, reviewBypass } = await import('../bypass-review.mjs');
  const { readLive } = await import('../github/bypass-review.mjs');
  const calls = [], env = { FIXTURE: 'inherited' };
  const run = async (argv, options) => {
    calls.push({ argv, ...options });
    if (response) { const r = response(argv, calls); if (r !== undefined) return r; }
    const endpoint = argv[2];
    const body = endpoint.includes('/rules/branches/')
      ? (discovery ?? RULED.rulesets.map(r => ({ ruleset_id: r.id, ruleset_source_type: r.source_type })))
      : (bodies[endpoint.split('/').at(-1)] ?? { enforcement: 'active', target: 'branch', current_user_can_bypass: 'always',
        bypass_actors: clone(manifest.rulesets.find(r => String(r.id) === endpoint.split('/').at(-1))?.bypass_actors ?? []) });
    return { status: 0, stdout: JSON.stringify(body) };
  };
  validateManifest(manifest);
  const live = await readLive({ ...manifest, committedIds: manifest.rulesets.map(r => r.id), env, at: AT }, run);
  const manifestBytes = JSON.stringify(manifest);
  const record = reviewBypass({ manifest, manifestBytes, live, at: AT });
  conformsV012(record); record.reviews.forEach((r, i) => coreRule(record.committedRulesets[i], r));
  return { record, calls, live, manifestBytes, env };
}
const actorBody = (actors, extra = {}) => ({ enforcement: 'active', target: 'branch', bypass_actors: actors, ...extra });
const reasons = r => r.extension.findings.filter(f => f.kind === 'unreadable').map(f => f.reason)
  .concat(r.extension.discovery.reason ?? []);

it('bypass-review: T1 committed bypass set equals the ruled set (repos.mainBypassActors A)', async () => {
  const files = { 'scripts/rulesets/main-bypass-set.json': manifestSource,
    'scripts/rulesets/main-required-checks.merge-queue.json': mergeSource,
    'scripts/rulesets/main-required-checks.rollback.json': rollbackSource };
  const root = snapshot(files);
  const read = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
  checkRuled(read(Object.keys(files)[0]), Object.keys(files).slice(1).map(read));
});
it.each(['swap', 'role', 'branch', 'source', 'invented'])('bypass-review: T1 rejects ruled-set mutation %s', change => {
  const m = clone(RULED);
  if (change === 'swap') [m.rulesets[0].bypass_actors[0].actor_type, m.rulesets[1].bypass_actors[0].actor_type] = ['OrganizationAdmin', 'RepositoryRole'];
  if (change === 'role') m.rulesets[0].bypass_actors[0].actor_id = 4;
  if (change === 'branch') m.branch = 'develop';
  if (change === 'source') m.rulesets[0].source_type = 'Organization';
  if (change === 'invented') { m.rulesets[0].ruling = 'repos.inventedBypass'; m.rulings.push('repos.inventedBypass'); }
  expect(() => checkRuled(m, [])).toThrow();
});
it('bypass-review: T2 equal sets match with no findings', async () => {
  const { record: r } = await scenario(); expect(r.outcome).toBe('match');
  expect(r.extension.findings).toEqual([]); r.reviews.forEach(v => expect(v.findings).toEqual([]));
});
it('bypass-review: T3 mode drift is extension-only with unchanged native identity', async () => {
  const { record: r } = await scenario({ bodies: { 24930207: actorBody([{ actor_type: 'OrganizationAdmin', bypass_mode: 'always' }]) } });
  expect(r.outcome).toBe('diverged'); expect(r.extension.findings).toEqual([
    { ruleset: 24930207, kind: 'scope-diverged', live: 'always', committed: 'pull_request' }]);
  expect(r.reviews[1]).toMatchObject({ live: { state: 'read', actors: [`${BASE}/fixtures/ours/forge/web-everything/organization-admin`] }, outcome: 'match', findings: [] });
});
it.each(['extra', 'empty', 'role'])('bypass-review: T4 actor difference %s', async change => {
  const actors = clone(RULED.rulesets[0].bypass_actors);
  if (change === 'extra') actors.push({ actor_type: 'Integration', actor_id: 9, bypass_mode: 'exempt' });
  if (change === 'empty') actors.length = 0;
  if (change === 'role') actors[0].actor_id = 4;
  const { record: r } = await scenario({ bodies: { 24883772: actorBody(actors) } });
  expect(r.outcome).toBe('diverged');
  expect(r.reviews[0].findings.map(f => f.kind)).toEqual(change === 'extra' ? ['live-only'] : change === 'empty' ? ['committed-only'] : ['live-only', 'committed-only']);
});
it.each(['absent', 'evaluate', 'extra'])('bypass-review: T5 two-way ruleset reconciliation %s', async change => {
  const discovery = RULED.rulesets.map(r => ({ ruleset_id: r.id, ruleset_source_type: r.source_type }));
  const bodies = {};
  if (change === 'absent') discovery.pop();
  if (change === 'evaluate') bodies[24883772] = actorBody(RULED.rulesets[0].bypass_actors, { enforcement: 'evaluate' });
  if (change === 'extra') discovery.push({ ruleset_id: 99, ruleset_source_type: 'Repository' });
  const { record: r, calls } = await scenario({ discovery, bodies });
  expect(r.outcome).toBe('diverged'); expect(r.extension.findings).toEqual([
    { ruleset: change === 'absent' ? 24930207 : change === 'extra' ? 99 : 24883772,
      kind: change === 'extra' ? 'ruleset-uncommitted' : 'ruleset-missing' }]);
  r.reviews.forEach(v => { expect(v.live.actors).toHaveLength(1); expect(v.findings).toEqual([]); });
  if (change === 'absent') expect(calls[2].argv[2]).toMatch(/rulesets\/24930207$/);
});
it.each(['missing', '403', '404', 'timeout', 'json', 'throw', 'mixed'])('bypass-review: T6 unreadable %s stays unknown', async change => {
  const bodies = change === 'mixed' ? { 24930207: actorBody([{ actor_type: 'OrganizationAdmin', bypass_mode: 'always' }]) } : {};
  const { record: r } = await scenario({ bodies, response: argv => {
    if (!argv[2].endsWith('/24883772')) return;
    if (change === 'missing' || change === 'mixed') return { status: 0, stdout: JSON.stringify({ enforcement: 'active', target: 'branch' }) };
    if (change === 'throw') throw new Error('fixture read failed');
    return { status: ['403', '404'].includes(change) ? Number(change) : 0, timedOut: change === 'timeout', stdout: change === 'json' ? '{' : '{}' };
  } });
  expect(r.outcome).toBe('unknown'); expect(r.reviews[0].live.state).toBe('unreadable');
  expect(r.reviews[0].findings).toEqual([]); expect(reasons(r).length).toBeGreaterThan(0);
  if (change === 'mixed') expect(r.extension.findings.some(f => f.kind === 'scope-diverged')).toBe(true);
});
it('bypass-review: T7 paginates until a short page', async () => {
  const { record: r, calls } = await scenario({ response: argv => argv[2].includes('/rules/branches/')
    ? { status: 0, stdout: JSON.stringify(argv[2].endsWith('page=1')
      ? Array.from({ length: 100 }, () => ({ ruleset_id: 24883772, ruleset_source_type: 'Repository' }))
      : [{ ruleset_id: 24930207, ruleset_source_type: 'Organization' }]) } : undefined });
  expect(r.outcome).toBe('match'); expect(calls.filter(c => c.argv[2].includes('/rules/branches/'))).toHaveLength(2);
});
it.each([null, 1])('bypass-review: T8 OrganizationAdmin identity ignores id %s', async actor_id => {
  expect((await scenario({ bodies: { 24930207: actorBody([{ actor_type: 'OrganizationAdmin', actor_id, bypass_mode: 'pull_request' }]) } })).record.outcome).toBe('match');
});
it.each([{ actor_type: 'Robot', bypass_mode: 'always' }, { actor_type: 'OrganizationAdmin', bypass_mode: 'sometimes' }])(
  'bypass-review: T8 unknown actor or mode refuses %j', async actor => {
    expect((await scenario({ bodies: { 24930207: actorBody([actor]) } })).record.outcome).toBe('unknown');
  });
it.each(['duplicate-id', 'duplicate-actor', 'empty-ruling', 'missing-ruling', 'unratified', 'mode', 'missing-list', 'id', 'limit', 'owner', 'branch', 'source', 'empty', 'owner-newline', 'repo-newline', 'branch-newline']) (
  'bypass-review: T9 malformed manifest %s refuses before any call', async change => {
    const m = clone(RULED), r = m.rulesets[0];
    if (change === 'duplicate-id') m.rulesets.push(clone(r));
    if (change === 'duplicate-actor') r.bypass_actors.push(clone(r.bypass_actors[0]));
    if (change === 'empty-ruling') r.ruling = '';
    if (change === 'missing-ruling') delete r.ruling;
    if (change === 'unratified') r.ruling = 'invented';
    if (change === 'mode') r.bypass_actors[0].bypass_mode = 'sometimes';
    if (change === 'missing-list') delete r.bypass_actors;
    if (change === 'id') r.id = 'abc';
    if (change === 'limit') m.rulesets = Array.from({ length: 51 }, (_, i) => ({ ...clone(r), id: i + 1 }));
    if (change === 'owner') m.owner = 'a/b';
    if (change === 'branch') m.branch = 'main branch';
    if (change.endsWith('-newline')) m[change.split('-')[0]] += '\n';
    if (change === 'source') r.source_type = 'Robot';
    if (change === 'empty') m.rulesets = [];
    const { validateManifest } = await import('../bypass-review.mjs');
    const calls = []; const run = (...args) => { calls.push(args); throw new Error('unexpected read'); };
    const validateThenRead = async () => { validateManifest(m); const { readLive } = await import('../github/bypass-review.mjs');
      await readLive({ ...m, committedIds: m.rulesets.map(x => x.id), env: {}, at: AT }, run); };
    await expect(validateThenRead()).rejects.toThrow(); expect(calls).toEqual([]);
  });
it('bypass-review: T10 hashes raw bytes, canonical pins and observed bodies; caller bypass is informative', async () => {
  const { record: r, manifestBytes } = await scenario();
  await scenario({ bodies: { 24930207: actorBody([{ actor_type: 'OrganizationAdmin', bypass_mode: 'always' }]) } });
  expect(r.runType).toBe(`${BASE}/fixtures/ours/we/bypass-review-run/v0.1`);
  expect(r.extension.type).toBe(`${BASE}/fixtures/ours/we/bypass-review-extension/v0.1`);
  expect(r.manifest).toEqual({ uri: `${BASE}/fixtures/ours/we/scripts/rulesets/main-bypass-set.json`, digest: { sha256: hash(manifestBytes) } });
  expect(r.committedRulesets[0].bypassActors[0].actor).toBe(`${BASE}/fixtures/ours/forge/web-everything/repository-role/5`);
  expect(r.committedRulesets[1].bypassActors[0].actor).toBe(`${BASE}/fixtures/ours/forge/web-everything/organization-admin`);
  r.committedRulesets.forEach(c => { expect(c.target).toBe('refs/heads/main'); expect(c.source).toEqual(r.manifest); });
  r.reviews.forEach((v, i) => { expect(v.live.observedAt).toBe(AT); expect(v.at).toBe(AT);
    expect(v.live.observation).toEqual({ uri: `https://api.github.com/repos/web-everything/web-everything/rulesets/${RULED.rulesets[i].id}`,
      digest: { sha256: hash(JSON.stringify({ enforcement: 'active', target: 'branch', current_user_can_bypass: 'always', bypass_actors: RULED.rulesets[i].bypass_actors })) } }); });
  expect(r.extension.observed).toEqual(RULED.rulesets.map(s => ({ ruleset: s.id, currentUserCanBypass: 'always' })));
  const changed = await scenario({ bodies: Object.fromEntries(RULED.rulesets.map(s => [s.id, actorBody(s.bypass_actors, { current_user_can_bypass: 'never' })])) });
  expect(changed.record.outcome).toBe(r.outcome); expect(changed.record.reviews.map(v => v.outcome)).toEqual(r.reviews.map(v => v.outcome));
  const wrong = clone(r.reviews[0]); wrong.committed.digest.sha256 = '0'.repeat(64);
  expect(() => coreRule(r.committedRulesets[0], wrong)).toThrow();
});
it.each(['reviewType', 'extra', 'kind', 'read-actors', 'unreadable-actors', 'digest', 'uri', 'hex', 'instant', 'at'])(
  'bypass-review: T10 schema rejects %s', async change => {
    const { record: r } = await scenario(), v = r.reviews[0];
    if (change === 'reviewType') delete v.reviewType;
    if (change === 'extra') v.findings = [{ actor: v.live.actors[0], kind: 'live-only', ruleset: 1 }];
    if (change === 'kind') v.findings = [{ actor: v.live.actors[0], kind: 'scope-diverged' }];
    if (change === 'read-actors') delete v.live.actors;
    if (change === 'unreadable-actors') v.live.state = 'unreadable';
    if (change === 'digest') delete v.committed.digest;
    if (change === 'uri') v.id = 'relative';
    if (change === 'hex') v.committed.digest.sha256 = 'ABCD';
    if (change === 'instant') v.live.observedAt = 'yesterday';
    if (change === 'at') r.at = 'yesterday';
    expect(() => conformsV012(r)).toThrow();
  });
it('bypass-review: T11 port layering and composition boundary', async () => {
  const files = {
    'scripts/lib/forge-adapter/bypass-review.mjs': portSource,
    'scripts/lib/forge-adapter/github/bypass-review.mjs': adapterSource,
    'scripts/operations/forge-bypass-review.mjs': cliSource,
  };
  const root = snapshot(files);
  for (const path of Object.keys(files)) {
    const text = readFileSync(join(root, path), 'utf8');
    if (path === 'scripts/lib/forge-adapter/bypass-review.mjs') { expect(text).not.toContain('gh'); expect(text).not.toContain('github/'); }
    if (path !== 'scripts/operations/forge-bypass-review.mjs') expect(text).not.toMatch(/import.*github\/bypass-review/);
    else expect(text).toMatch(/import.*github\/bypass-review/);
  }
});
it.each([{ owner: 'a/b' }, { branch: 'main branch' }, { committedIds: ['1;2'] },
  { owner: 'owner\n' }, { repo: 'repo\n' }, { branch: 'main\n' }, { committedIds: ['1\n'] }])(
  'bypass-review: T12 unsafe adapter argv %j refuses before IO', async override => {
    const { readLive } = await import('../github/bypass-review.mjs'); const calls = [];
    await expect(readLive({ ...RULED, committedIds: [24883772], env: {}, at: AT, ...override }, (...args) => calls.push(args))).rejects.toThrow();
    expect(calls).toEqual([]);
  });
it.each(['timeout', 'pagination-repeat', 'page-limit', 'id-limit', 'union-limit', 'not-array', 'missing-id', 'bad-id', 'null', 'object', 'string', 'negative', 'fraction', 'duplicate-actor', 'missing-enforcement', 'missing-target', 'source-conflict'])(
  'bypass-review: T13 bounded malformed read %s stays unknown', async change => {
    const { record: r, calls } = await scenario({ response: (argv, calls) => {
      if (argv[2].includes('/rules/branches/')) {
        if (change === 'timeout') return { status: null, timedOut: true, stdout: '' };
        let page;
        if (change === 'pagination-repeat') page = Array.from({ length: 100 }, () => ({ ruleset_id: 24883772, ruleset_source_type: 'Repository' }));
        if (change === 'page-limit') page = Array.from({ length: 100 }, (_, i) => ({ ruleset_id: 24883772, ruleset_source_type: 'Repository', rule: i + calls.length }));
        if (change === 'id-limit' || change === 'union-limit') page = Array.from({ length: change === 'id-limit' ? 51 : 49 }, (_, i) => ({ ruleset_id: i + 1, ruleset_source_type: 'Repository' }));
        if (change === 'not-array') page = {};
        if (change === 'missing-id') page = [{}];
        if (change === 'bad-id') page = [{ ruleset_id: 'abc', ruleset_source_type: 'Repository' }];
        if (change === 'source-conflict') page = [{ ruleset_id: 24883772, ruleset_source_type: 'Repository' }, { ruleset_id: 24883772, ruleset_source_type: 'Organization' }];
        if (page !== undefined) return { status: 0, stdout: JSON.stringify(page) };
      } else if (argv[2].endsWith('/24883772')) {
        const body = actorBody([{ actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'pull_request' }]);
        if (change === 'null') body.bypass_actors = null;
        if (change === 'object') body.bypass_actors = {};
        if (change === 'string') body.bypass_actors[0].actor_id = '5';
        if (change === 'negative') body.bypass_actors[0].actor_id = -5;
        if (change === 'fraction') body.bypass_actors[0].actor_id = 5.5;
        if (change === 'duplicate-actor') body.bypass_actors.push(clone(body.bypass_actors[0]));
        if (change === 'missing-enforcement') delete body.enforcement;
        if (change === 'missing-target') delete body.target;
        return { status: 0, stdout: JSON.stringify(body) };
      }
    } });
    expect(r.outcome).toBe('unknown'); expect(reasons(r).length).toBeGreaterThan(0);
    if (['timeout', 'pagination-repeat', 'page-limit', 'id-limit', 'union-limit'].includes(change))
      expect(reasons(r)).toContain(change === 'union-limit' ? 'id-limit' : change);
    if (change === 'page-limit') expect(calls.filter(c => c.argv[2].includes('/rules/branches/'))).toHaveLength(10);
    if (change.includes('limit') && change !== 'page-limit') expect(calls.filter(c => c.argv[2].includes('/rulesets/'))).toEqual([]);
    calls.forEach(c => expect(c.timeoutMs).toBe(30000));
  });
