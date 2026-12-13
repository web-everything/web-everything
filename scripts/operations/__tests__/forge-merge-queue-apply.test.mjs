// @vitest-environment node
import { beforeAll, expect, it, vi, onTestFinished } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let main, createGithubMergeQueueAdapter;
vi.mock('../../lib/gh-throttle.mjs', () => ({ execFileSyncThrottled: () => { throw Error('uninjected runner'); } }));
beforeAll(async () => {
  ({ main } = await import('../forge-merge-queue-apply.mjs'));
  ({ createGithubMergeQueueAdapter } = await import('../../lib/forge-adapter/github/merge-queue.mjs'));
});
const MIN = 'min_entries_to_merge', WAIT = 'min_entries_to_merge_wait_minutes';
const queue = b => b.rules.find(r => r.type === 'merge_queue').parameters;
function harness(t) {
  const root = mkdtempSync(join(tmpdir(), 'mq-cli-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts/rulesets'), { recursive: true });
  const committed = { name: 'main: required checks', target: 'branch', enforcement: 'active', conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }], rules: [
      { type: 'merge_queue', parameters: { [MIN]: 1, [WAIT]: 5, merge_method: 'MERGE', max_entries_to_build: 5, max_entries_to_merge: 5, grouping_strategy: 'ALLGREEN', check_response_timeout_minutes: 60 } },
      { type: 'required_status_checks', parameters: { required_status_checks: ['test', 'smoke', 'daemon-soak', 'soak-replay-gate', 'merge-gate'].map(context => ({ context, integration_id: 15368 })) } },
    ] };
  const profiles = { owner: 'fixture', repo: 'repository', rulesetId: '7', active: 'baseline', profiles: { trial: { [MIN]: 2, [WAIT]: 5 } } };
  const write = (name, value) => writeFileSync(join(root, `scripts/rulesets/main-required-checks.merge-queue${name}.json`), JSON.stringify(value));
  write('', committed); write('.profiles', profiles);
  let state = { ...structuredClone(committed), id: 7, updated_at: '0', _links: { self: '0' } }, writes = 0;
  const output = [], calls = [];
  const run = vi.fn((args, options) => {
    calls.push({ args: [...args], options });
    if (args.includes('PUT')) {
      state = { ...JSON.parse(readFileSync(args.at(-1), 'utf8')), id: 7, updated_at: String(++writes), _links: { self: String(writes) } };
    }
    return { status: 0, stdout: JSON.stringify(state) };
  });
  const invoke = (argv = [], extra = {}) => main({ argv, env: {}, run, root, tmpRoot: root, stdout: text => output.push(text), ...extra });
  return { root, committed, profiles, write, run, calls, output, invoke, get state() { return state; }, set state(b) { state = b; } };
}
const apply = ['--profile=trial', '--apply'], auth = { env: { FORGE_RULESET_ADMIN_TOKEN: 'x' } };
const endpoint = 'repos/fixture/repository/rulesets/7';
const puts = h => h.calls.filter(c => c.args.includes('PUT'));

it('A1 defaults to a read-only dry run, prints the plan, and requires an explicit apply profile', async t => {
  const h = harness(t); expect(await h.invoke()).toBe(0); expect(h.calls.map(c => c.args)).toEqual([['api', endpoint]]);
  expect(h.output.join('\n')).toContain('no change');
  h.calls.length = 0; expect(await h.invoke(['--apply'], auth)).toBe(1); expect(h.calls).toEqual([]);
});
it('A2 apply requires the admin token, with no personal-login fallback or calls', async t => {
  const h = harness(t); expect(await h.invoke(apply)).toBe(1); expect(h.calls).toEqual([]);
  expect(h.output.join('\n')).toContain('FORGE_RULESET_ADMIN_TOKEN');
});
it('A3 changed observedHash at the pre-write re-read refuses with zero PUT', async t => {
  const h = harness(t), base = h.run.getMockImplementation();
  h.run.mockImplementation((a, o) => { if (h.calls.length === 1) h.state.updated_at = 'changed'; return base(a, o); });
  expect(await h.invoke(apply, auth)).toBe(1); expect(puts(h)).toEqual([]); expect(h.output.join('\n')).toMatch(/observedHash.*changed/);
});
it('A4 divergent readback prints a diff and never applied', async t => {
  const h = harness(t), base = h.run.getMockImplementation();
  h.run.mockImplementation((a, o) => { if (h.calls.length === 3) h.state.rules[1].parameters.required_status_checks.pop(); return base(a, o); });
  expect(await h.invoke(apply, auth)).toBe(1); expect(puts(h)).toHaveLength(1);
  expect(h.output.join('\n')).toMatch(/diff.*rules/); expect(h.output.join('\n')).not.toMatch(/^applied/m);
});
it('A5 unsupported capability routes to a person before runner calls, including a fresh capability refusal', async t => {
  for (const initiallySupported of [false, true]) {
    const h = harness(t); let reads = 0;
    const capabilities = () => initiallySupported && ++reads === 1 ? { 'forge.merge-queue': { support: 'native' } } : {};
    expect(await h.invoke(apply, { ...auth, capabilities })).toBe(1);
    expect(puts(h)).toEqual([]); expect(h.calls).toHaveLength(initiallySupported ? 1 : 0);
    expect(h.output.join('\n')).toMatch(/person action.*capability/);
  }
});
it('A6 rollback round-trip compares bodyHash while updated_at and _links change', async t => {
  const h = harness(t), adapter = createGithubMergeQueueAdapter(h.run, { env: {}, cwd: h.root, tmpRoot: h.root });
  const start = await adapter.readRuleset(h.profiles);
  expect(await h.invoke(apply, auth)).toBe(0);
  expect(await h.invoke(['--profile=baseline', '--apply'], auth)).toBe(0);
  const end = await adapter.readRuleset(h.profiles);
  expect(end.bodyHash).toBe(start.bodyHash); expect(end.observedHash).not.toBe(start.observedHash);
  expect(h.output.filter(line => line.startsWith('applied'))).toHaveLength(2);
});
it('A6 rollback preserves intervening enforcement and reports divergence: enforcement', async t => {
  const h = harness(t); expect(await h.invoke(apply, auth)).toBe(0); h.state.enforcement = 'evaluate';
  expect(await h.invoke(['--profile=baseline', '--apply'], auth)).toBe(0);
  expect(h.state.enforcement).toBe('evaluate'); expect(queue(h.state)).toMatchObject({ [MIN]: 1, [WAIT]: 5 });
  expect(h.output.join('\n')).toContain('divergence: enforcement');
});
it('A6 untrusted divergence field names cannot inject terminal controls or an applied line', async t => {
  const h = harness(t); expect(await h.invoke(apply, auth)).toBe(0);
  h.state['extra\napplied forged\u001b'] = true;
  expect(await h.invoke(['--profile=baseline', '--apply'], auth)).toBe(0);
  expect(h.output.join('\n')).not.toContain('\u001b');
  expect(h.output.join('\n').split('\n').filter(line => line.startsWith('applied'))).toHaveLength(2);
});
it('A7 real composition reaches exactly GET, GET, PUT --input, GET with GH_TOKEN and bounded argv IO', async t => {
  const h = harness(t); expect(await h.invoke(apply, auth)).toBe(0);
  expect(h.calls.map(c => c.args)).toEqual([['api', endpoint], ['api', endpoint], ['api', '-X', 'PUT', endpoint, '--input', expect.any(String)], ['api', endpoint]]);
  for (const { options } of h.calls) {
    expect(options.env.GH_TOKEN).toBe('x'); expect(options.cwd).toBe(h.root);
    expect(options.timeout).toBe(30_000); expect(options.maxBuffer).toBe(1024 * 1024);
    expect(options.throttle).toMatchObject({ personalRoute: false, noMemo: true, maxAttempts: 1, acquireTimeoutMs: 5000 });
  }
  expect(h.output.join('\n')).toMatch(/observedHash: [a-f0-9]{64}/);
  expect(readdirSync(h.root)).toEqual(['scripts']);
});
it('A8 documented limitation: an edit between re-read and PUT is overwritten undetected; exclusive access is the only guard', async t => {
  const h = harness(t), base = h.run.getMockImplementation();
  h.run.mockImplementation((a, o) => { if (a.includes('PUT')) h.state.bypass_actors = []; return base(a, o); });
  expect(await h.invoke(apply, auth)).toBe(0); expect(h.state.bypass_actors).toEqual(h.committed.bypass_actors);
  expect(h.output.join('\n')).toMatch(/^applied/m); expect(h.output.join('\n')).toContain('observedHash');
});
it('A9 baseline already at target still reports divergence', async t => {
  const h = harness(t); h.state.enforcement = 'evaluate';
  expect(await h.invoke(['--profile=baseline', '--apply'], auth)).toBe(0);
  expect(puts(h)).toEqual([]);
  expect(h.output.join('\n')).toContain('plan: no change');
  expect(h.output.join('\n')).toContain('divergence: enforcement');
  expect(h.output.join('\n')).not.toMatch(/^applied/m);
});
it('A9b baseline dry run reports divergence', async t => {
  const h = harness(t); h.state.enforcement = 'evaluate';
  expect(await h.invoke(['--profile=baseline'])).toBe(0);
  expect(h.calls.map(c => c.args)).toEqual([['api', endpoint]]);
  expect(h.output.join('\n')).toContain('plan: no change');
  expect(h.output.join('\n')).toContain('divergence: enforcement');
  expect(h.output.join('\n')).not.toMatch(/^applied/m);
});
it.each(['missing', 'malformed', 'oversized'])('unreadable %s local declaration refuses before IO with operator fallback', async (mode, t) => {
  const h = harness(t), path = join(h.root, 'scripts/rulesets/main-required-checks.merge-queue.profiles.json');
  if (mode === 'missing') rmSync(path); else writeFileSync(path, mode === 'malformed' ? '{' : ' '.repeat(1024 * 1024 + 1));
  expect(await h.invoke(apply, auth)).toBe(1); expect(h.calls).toEqual([]); expect(h.output.join('\n')).toMatch(/operator/);
});
it('changed local declaration inside the lock refuses and releases the lock without PUT', async t => {
  const h = harness(t), base = h.run.getMockImplementation();
  h.run.mockImplementation((a, o) => { const result = base(a, o); h.profiles.profiles.trial[MIN] = 3; h.write('.profiles', h.profiles); return result; });
  expect(await h.invoke(apply, auth)).toBe(1); expect(puts(h)).toEqual([]); expect(h.output.join('\n')).toMatch(/declarations changed/);
  expect(readdirSync(h.root)).toEqual(['scripts']);
});
it('concurrent local apply refuses with a named operator action while the first holds the lock', async t => {
  const h = harness(t), base = h.run.getMockImplementation(); let second;
  h.run.mockImplementation(async (a, o) => { if (!h.calls.length) second = await h.invoke(apply, auth); return base(a, o); });
  expect(await h.invoke(apply, auth)).toBe(0); expect(second).toBe(1); expect(puts(h)).toHaveLength(1);
  expect(h.output.join('\n')).toMatch(/lock.*operator/);
});
it('case variants of GitHub owner and repository refuse concurrent apply before IO and release the shared lock', async t => {
  for (const [owner, repo] of [['FIXTURE', 'repository'], ['fixture', 'REPOSITORY'], ['FiXtUrE', 'RePoSiToRy']]) {
    const holder = harness(t), contender = harness(t), base = holder.run.getMockImplementation();
    contender.profiles.owner = owner; contender.profiles.repo = repo;
    contender.write('.profiles', contender.profiles);
    let second;
    holder.run.mockImplementation(async (args, options) => {
      const result = base(args, options);
      if (holder.calls.length === 1) second = await contender.invoke(apply, { ...auth, tmpRoot: holder.root });
      return result;
    });
    expect(await holder.invoke(apply, auth)).toBe(0);
    expect(second).toBe(1); expect(contender.calls).toEqual([]);
    expect(contender.output.join('\n')).toMatch(/lock.*operator/);
    expect(contender.output.join('\n')).not.toMatch(/^applied/m);
    expect(puts(holder)).toHaveLength(1);
    expect(readdirSync(holder.root)).toEqual(['scripts']);
    expect(await contender.invoke(apply, { ...auth, tmpRoot: holder.root })).toBe(0);
    expect(puts(contender)).toHaveLength(1);
    expect(readdirSync(holder.root)).toEqual(['scripts']);
  }
});
it.each([403, null])('failed or ambiguous PUT result %s refuses without applied or retry', async (status, t) => {
  const h = harness(t), base = h.run.getMockImplementation();
  h.run.mockImplementation((a, o) => { const result = base(a, o); return a.includes('PUT') ? { status, stdout: '{}' } : result; });
  expect(await h.invoke(apply, auth)).toBe(1); expect(h.calls).toHaveLength(3); expect(h.output.join('\n')).not.toMatch(/^applied/m);
});
