// @vitest-environment node
// @repo-scanning-test scope=files
import { beforeAll, describe, expect, it, vi, onTestFinished } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scopedScanFiles } from '../../repo-scan-tests.mjs';
import { resolveGhJsonParseRetry } from '../../gh-throttle.mjs';

// The retry resolver's operator store is host-only; keep this fixture independent of it.
vi.mock('../../operator-override-reader.mjs', async importOriginal => ({
  ...await importOriginal(),
  readOperatorOverrides: () => ({ readable: true, values: {} }),
}));

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const sourceFiles = [
  'scripts/lib/forge-adapter/merge-queue.mjs',
  'scripts/lib/forge-adapter/github/merge-queue.mjs',
  'scripts/lib/forge-adapter/github/capabilities.mjs',
  'scripts/operations/forge-merge-queue-apply.mjs',
];
let createMergeQueuePort, createGithubMergeQueueAdapter, canonicalJson, shippedProfiles;
beforeAll(async () => {
  ({ createMergeQueuePort, canonicalJson } = await import('../merge-queue.mjs'));
  ({ createGithubMergeQueueAdapter } = await import('../github/merge-queue.mjs'));
  shippedProfiles = (await import('../../../rulesets/main-required-checks.merge-queue.profiles.json')).default;
});

const MIN = 'min_entries_to_merge', WAIT = 'min_entries_to_merge_wait_minutes';
const queue = body => body.rules.find(r => r.type === 'merge_queue').parameters;
const committed = () => ({
  name: 'main: required checks', target: 'branch', enforcement: 'active',
  conditions: { ref_name: { exclude: [], include: ['~DEFAULT_BRANCH'] } },
  rules: [
    { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, do_not_enforce_on_create: false,
      required_status_checks: ['test', 'smoke', 'daemon-soak', 'soak-replay-gate', 'merge-gate'].map(context => ({ context, integration_id: 15368 })) } },
    { type: 'merge_queue', parameters: { merge_method: 'MERGE', max_entries_to_build: 5, [MIN]: 1, max_entries_to_merge: 5,
      [WAIT]: 5, grouping_strategy: 'ALLGREEN', check_response_timeout_minutes: 60 } },
    { type: 'workflows', parameters: { do_not_enforce_on_create: false, workflows: ['ci', 'merge-gate', 'soak-replay-gate'].map(n =>
      ({ path: `.github/workflows/${n}.yml`, repository_id: 1142650361, ref: 'refs/heads/main' })) } },
  ], bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
});
const profiles = () => ({ owner: 'owner', repo: 'repo', rulesetId: '123', active: 'baseline', profiles: { trial: { [MIN]: 2, [WAIT]: 5 } } });
const live = () => {
  const b = committed();
  b.rules.push({ type: 'future_rule', parameters: { nested: { list: [3, 1] } } });
  queue(b).future_parameter = { preserve: ['yes'] };
  return { ...b, id: 123, node_id: 'node', _links: { self: 'link' }, created_at: 'before', updated_at: 'now',
    source: 'owner/repo', source_type: 'Repository', current_user_can_bypass: true };
};
const capability = { ok: true, support: 'native' };
function harness(t, body = live(), result) {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'mq-port-'));
  onTestFinished(() => rmSync(tmpRoot, { recursive: true, force: true }));
  const run = vi.fn(() => result ?? { status: 0, stdout: JSON.stringify(body) });
  const adapter = createGithubMergeQueueAdapter(run, { env: {}, cwd: tmpRoot, tmpRoot });
  const port = createMergeQueuePort({ capability, adapter });
  return { run, adapter, port, plan: (c = committed(), p = profiles(), profile = 'trial') => port.plan({ committed: c, profiles: p, profile }) };
}
const withoutGrouping = body => {
  const b = structuredClone(body); delete queue(b)[MIN]; delete queue(b)[WAIT]; return b;
};

describe('forge.merge-queue', () => {
  it('merge-queue: T1 trial plan changes only min_entries_to_merge and min_entries_to_merge_wait_minutes and keeps every other ruleset field byte-identical', async t => {
    expect(shippedProfiles).toEqual({ owner: 'web-everything', repo: 'web-everything', rulesetId: '24883772', active: 'baseline', profiles: { trial: { [MIN]: 2, [WAIT]: 5 } } });
    for (const wait of [5, 2]) {
      const b = live(); queue(b)[WAIT] = wait;
      const h = harness(t, b), before = await h.adapter.readRuleset(profiles());
      const p = await h.plan();
      expect(queue(p.writable)).toMatchObject({ [MIN]: 2, [WAIT]: 5 });
      expect(p.changes).toEqual(wait === 5 ? { [MIN]: { from: 1, to: 2 } } : { [MIN]: { from: 1, to: 2 }, [WAIT]: { from: 2, to: 5 } });
      expect(JSON.stringify(withoutGrouping(p.writable))).toBe(JSON.stringify(withoutGrouping(before.writable)));
      expect(h.run.mock.calls.every(([a]) => !a.includes('PUT'))).toBe(true);
    }
  });
  it.each(['committed', 'live'])('T2 HEADGREEN in %s refuses with a named person action and no write', async (where, t) => {
    const c = committed(), b = live(); queue(where === 'live' ? b : c).grouping_strategy = 'HEADGREEN';
    const h = harness(t, b); await expect(h.plan(c)).rejects.toThrow(/person action.*ALLGREEN/);
    expect(h.run.mock.calls.some(([a]) => a.includes('PUT'))).toBe(false);
  });
  it('T3 pinned drift refuses before building a PUT body', async t => {
    const b = live(); queue(b).max_entries_to_build = 8;
    const h = harness(t, b); await expect(h.plan()).rejects.toThrow(/person action.*pinned drift.*max_entries_to_build/);
    expect(h.run).toHaveBeenCalledTimes(1);
  });
  it.each([[MIN, 0], [MIN, 4], [WAIT, 11], [WAIT, -1], ['unexpected', 2]])('T4 bounds or undeclared key %s=%s refuses', async (key, value, t) => {
    const p = profiles(); p.profiles.trial[key] = value;
    const h = harness(t); await expect(h.plan(committed(), p)).rejects.toThrow(/person action/); expect(h.run).not.toHaveBeenCalled();
  });
  it('T4 minimum greater than maximum merge refuses', async t => {
    const c = committed(); queue(c).max_entries_to_merge = 1;
    const h = harness(t); await expect(h.plan(c)).rejects.toThrow(/bounds/); expect(h.run).not.toHaveBeenCalled();
  });
  it.each(['absent', 'duplicate', 'name'])('T5 %s merge queue identity refuses', async (mode, t) => {
    const b = live();
    if (mode === 'absent') b.rules = b.rules.filter(r => r.type !== 'merge_queue');
    if (mode === 'duplicate') b.rules.push(structuredClone(b.rules[1]));
    if (mode === 'name') b.name = 'different';
    const h = harness(t, b); await expect(h.plan()).rejects.toThrow(new RegExp(mode === 'name' ? 'name' : mode));
    expect(h.run.mock.calls.some(([a]) => a.includes('PUT'))).toBe(false);
  });
  it('T6 strips all read-only keys and keeps bypass actors in the actual PUT', async t => {
    const b = live(); b.bypass_actors.push({ actor_id: 88, actor_type: 'Integration', bypass_mode: 'always' });
    const h = harness(t, b), p = await h.plan();
    h.run.mockImplementation(args => {
      if (args.includes('PUT')) {
        const sent = JSON.parse(readFileSync(args.at(-1), 'utf8'));
        for (const key of ['id', 'node_id', '_links', 'created_at', 'updated_at', 'source', 'source_type', 'current_user_can_bypass']) expect(sent).not.toHaveProperty(key);
        expect(sent.bypass_actors).toEqual(b.bypass_actors);
      }
      return { status: 0, stdout: JSON.stringify({ ...b, ...p.writable }) };
    });
    await h.adapter.writeRuleset(profiles(), p.writable);
    expect(h.run.mock.calls.filter(([a]) => a.includes('PUT'))).toHaveLength(1);
  });
  it('canonical hashes sort nested numeric-looking object keys lexically and retain array order', () => {
    expect(canonicalJson({ z: [{ 2: 'two', 10: 'ten', b: 1, a: 0 }], a: 1 }))
      .toBe('{"a":1,"z":[{"10":"ten","2":"two","a":0,"b":1}]}');
    expect(canonicalJson([2, 1])).toBe('[2,1]');
  });
  it('T7 already at target says no change and never writes', async t => {
    const b = live(); queue(b)[MIN] = 2; const h = harness(t, b);
    expect((await h.plan()).status).toBe('no change'); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it.each([{ status: 403, stdout: '{}' }, { status: 404, stdout: '{}' }, { status: 0, stdout: '{' },
    { status: null, stdout: '{}' }, { status: 0, stdout: 'x'.repeat(1024 * 1024 + 1) }])('T8 unknown or oversized read refuses; operator must inspect before retrying', async (result, t) => {
    const h = harness(t, live(), result); await expect(h.plan()).rejects.toThrow(/unknown.*operator/); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it('T8 runner timeout refuses without retry or a write', async t => {
    const h = harness(t); h.run.mockImplementation(() => { throw Error('timed out'); });
    await expect(h.plan()).rejects.toThrow(/unknown.*operator/); expect(h.run).toHaveBeenCalledTimes(1);
  });
  it('merge-queue: T8b adapter disables runner transient-read retries on every call', async t => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'mq-retries-'));
    onTestFinished(() => rmSync(tmpRoot, { recursive: true, force: true }));
    const preferences = join(tmpRoot, 'preferences.json');
    writeFileSync(preferences, JSON.stringify({ ghJsonParseRetry: { retries: 5, backoffMs: 60_000 } }));
    const env = { GH_TOKEN: 'fixture-token', FIXTURE_KEY: 'preserved', WE_PLATFORM_PREFERENCES_FILE: preferences,
      WE_GH_JSON_RETRIES: '5', WE_GH_JSON_RETRY_BACKOFF_MS: '60000' };
    const run = vi.fn(() => ({ status: 0, stdout: JSON.stringify(live()) }));
    const adapter = createGithubMergeQueueAdapter(run, { env, cwd: tmpRoot, tmpRoot });
    const read = await adapter.readRuleset(profiles());
    await adapter.writeRuleset(profiles(), read.writable);
    expect(run.mock.calls.map(([args]) => args.includes('PUT') ? 'PUT' : 'GET')).toEqual(['GET', 'PUT', 'GET']);
    for (const [, opts] of run.mock.calls) {
      expect(opts.throttle.maxAttempts).toBe(1);
      expect(resolveGhJsonParseRetry(opts.env).retries).toBe(0);
      expect(resolveGhJsonParseRetry(opts.env).backoffMs).toBe(0);
      expect(opts.env).toMatchObject({ GH_TOKEN: env.GH_TOKEN, FIXTURE_KEY: env.FIXTURE_KEY, WE_PLATFORM_PREFERENCES_FILE: preferences });
      expect(opts.cwd).toBe(tmpRoot);
    }
    expect(env.WE_GH_JSON_RETRIES).toBe('5');
    expect(env.WE_GH_JSON_RETRY_BACKOFF_MS).toBe('60000');
  });
  it.each([['owner', 'o;bad'], ['repo', 'x\n'], ['rulesetId', '12/3'], ['owner', ''], ['rulesetId', 123]])('T9 rejects invalid argv identity %s', async (key, value, t) => {
    const p = profiles(); p[key] = value; const h = harness(t);
    await expect(h.plan(committed(), p)).rejects.toThrow(/target/); expect(h.run).not.toHaveBeenCalled();
    await expect(h.adapter.readRuleset(p)).rejects.toThrow(/target/); expect(h.run).not.toHaveBeenCalled();
  });
  it('T10 scoped layering: only the CLI composes the GitHub modules; the port has no GitHub IO', () => {
    const listed = ['scripts/lib/forge-adapter', 'scripts/lib/forge-adapter/github', 'scripts/operations']
      .flatMap(directory => readdirSync(join(root, directory)).map(name => `${directory}/${name}`))
      .filter(file => sourceFiles.includes(file));
    expect(listed.sort()).toEqual([...sourceFiles].sort());
    const files = scopedScanFiles(listed, { VERIFY_SCAN_FILES: process.env.VERIFY_SCAN_FILES });
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      if (!file.includes('/github/')) expect(source).not.toContain('gh api');
      if (file.endsWith('/forge-adapter/merge-queue.mjs')) expect(source).not.toMatch(/(?:from\s*|import\s*\()["'].*github\//);
      if (!file.endsWith('/forge-merge-queue-apply.mjs')) expect(source).not.toMatch(/(?:from\s*|import\s*\()["'].*github\/(?:capabilities|merge-queue)\.mjs/);
    }
  });
  it.each(['trial missing', 'key missing', 'extra profile', 'bad active', 'missing active', 'null', 'string', 'fraction', 'boolean', 'pinned missing', 'pinned type'])('T11 schema %s refuses before runner calls', async (mode, t) => {
    const c = committed(), p = profiles();
    if (mode === 'trial missing') delete p.profiles.trial;
    if (mode === 'key missing') delete p.profiles.trial[MIN];
    if (mode === 'extra profile') p.profiles.other = {};
    if (mode === 'bad active') p.active = 'canary';
    if (mode === 'missing active') delete p.active;
    if (['null', 'string', 'fraction', 'boolean'].includes(mode)) p.profiles.trial[MIN] = { null: null, string: '2', fraction: 2.5, boolean: true }[mode];
    if (mode === 'pinned missing') delete queue(c).max_entries_to_build;
    if (mode === 'pinned type') queue(c).max_entries_to_build = '5';
    const h = harness(t); await expect(h.plan(c, p)).rejects.toThrow(/person action/); expect(h.run).not.toHaveBeenCalled();
  });
  it('T12 actual PUT preserves workflows, integration ids, future rules and unknown queue parameters exactly', async t => {
    const b = live(), h = harness(t, b), p = await h.plan(); let sent;
    h.run.mockImplementation(args => {
      if (args.includes('PUT')) sent = JSON.parse(readFileSync(args.at(-1), 'utf8'));
      return { status: 0, stdout: JSON.stringify({ ...b, ...p.writable }) };
    });
    await h.adapter.writeRuleset(profiles(), p.writable);
    expect(sent.rules.filter(r => r.type !== 'merge_queue')).toEqual(b.rules.filter(r => r.type !== 'merge_queue'));
    expect(queue(sent).future_parameter).toEqual(queue(b).future_parameter);
  });
});
