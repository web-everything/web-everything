import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';

const AT = '2026-12-13T17:00:00.000Z';
const manifest = () => ({ owner: 'web-everything', repo: 'web-everything', branch: 'main',
  rulings: ['repos.mainBypassActors', 'delivery.forceMergeToUnblock', 'delivery.forceMergeProtocol'],
  rulesets: [
    { id: 24883772, name: 'main: required checks', source_type: 'Repository', ruling: 'repos.mainBypassActors',
      bypass_actors: [{ actor_type: 'RepositoryRole', actor_id: 5, bypass_mode: 'pull_request' }] },
    { id: 24930207, name: 'web-everything main: pinned CI workflows', source_type: 'Organization', ruling: 'repos.mainBypassActors',
      bypass_actors: [{ actor_type: 'OrganizationAdmin', bypass_mode: 'pull_request' }] },
  ] });
const roots = [];
afterEach(() => { vi.restoreAllMocks(); roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'bypass-cli-')); roots.push(root);
  const path = join(root, 'manifest.json'); writeFileSync(path, JSON.stringify(manifest())); return { root, path };
}
async function invoke(change = 'match', extra = {}) {
  const { main } = await import('../forge-bypass-review.mjs');
  const { root, path } = fixture(), calls = [], stdout = [], stderr = [], env = extra.env ?? { FIXTURE: 'inherited' };
  const run = async (argv, opts) => {
    calls.push({ argv, ...opts });
    expect(argv.slice(0, 2)).toEqual(['gh', 'api']);
    for (const flag of ['-X', '--method', '-f', '-F', '--input', '--jq', 'auth']) expect(argv).not.toContain(flag);
    expect(argv[2]).toMatch(/^repos\/web-everything\/web-everything\/(?:rules\/branches\/main\?per_page=100&page=\d+|rulesets\/\d+)$/);
    expect(opts.env).toBe(env); expect(opts.timeoutMs).toBe(30000);
    if (change === 'unknown') return { status: 403, stdout: '{}' };
    if (change === 'timeout') return { status: null, timedOut: true, stdout: '' };
    if (change === 'repeat') return { status: 0, stdout: JSON.stringify(Array.from({ length: 100 }, () => ({ ruleset_id: 24883772, ruleset_source_type: 'Repository' }))) };
    if (change === 'malformed') return { status: 0, stdout: '{' };
    if (argv[2].includes('/rules/branches/')) {
      const rules = manifest().rulesets.map(r => ({ ruleset_id: r.id, ruleset_source_type: r.source_type }));
      if (change === 'absent') rules.pop();
      if (change === 'pages') return { status: 0, stdout: JSON.stringify(argv[2].endsWith('page=1') ? Array(100).fill(rules[0]) : [rules[1]]) };
      return { status: 0, stdout: JSON.stringify(rules) };
    }
    const ruleset = manifest().rulesets.find(r => argv[2].endsWith(`/${r.id}`));
    if (change === 'diverged' && ruleset.id === 24930207) ruleset.bypass_actors[0].bypass_mode = 'always';
    if (change === 'empty') ruleset.bypass_actors = [];
    return { status: 0, stdout: JSON.stringify({ enforcement: 'active', target: 'branch', bypass_actors: ruleset.bypass_actors, current_user_can_bypass: 'always' }) };
  };
  if (change === 'bad-manifest') writeFileSync(path, '{}');
  if (change === 'bad-json') writeFileSync(path, '{');
  if (change === 'missing') rmSync(path);
  const code = await main({ argv: [], manifestPath: path, cwd: root, env, run, now: () => AT,
    stdout: s => stdout.push(s), stderr: s => stderr.push(s), ...extra });
  // Assert outside the injected runner: production correctly converts runner exceptions into unknown.
  for (const call of calls) {
    expect(call.argv.slice(0, 2)).toEqual(['gh', 'api']);
    expect(call.argv.slice(3)).toEqual(['--hostname', 'github.com']);
    for (const flag of ['-X', '--method', '-f', '-F', '--input', '--jq', 'auth']) expect(call.argv).not.toContain(flag);
    expect(call.argv[2]).toMatch(/^repos\/web-everything\/web-everything\/(?:rules\/branches\/main\?per_page=100&page=\d+|rulesets\/\d+)$/);
    expect(call.env).toBe(env); expect(call.timeoutMs).toBe(30000);
  }
  return { code, calls, stdout, stderr, record: stdout.length ? JSON.parse(stdout.join('')) : null };
}
it.each(['match', 'diverged', 'empty', 'unknown', 'timeout', 'repeat', 'malformed', 'pages', 'absent'])(
  'forge-bypass-review: A1 A4 GET-only argv and inherited environment for %s', async change => {
    const result = await invoke(change); expect(result.calls.length).toBeGreaterThan(0);
    expect(result.stdout).toHaveLength(1);
  });
it('forge-bypass-review: A2 real composition calls discovery then the sorted union exactly once', async () => {
  const { calls, code } = await invoke(); expect(code).toBe(0);
  expect(calls.map(c => c.argv)).toEqual([
    ['gh', 'api', 'repos/web-everything/web-everything/rules/branches/main?per_page=100&page=1', '--hostname', 'github.com'],
    ['gh', 'api', 'repos/web-everything/web-everything/rulesets/24883772', '--hostname', 'github.com'],
    ['gh', 'api', 'repos/web-everything/web-everything/rulesets/24930207', '--hostname', 'github.com'],
  ]);
});
it.each([
  { GH_HOST: 'github.enterprise.example' },
  { GH_REPO: 'github.enterprise.example/web-everything/web-everything' },
  { GH_HOST: 'github.enterprise.example', GH_REPO: 'other.enterprise.example/web-everything/web-everything' },
])('forge-bypass-review: API host matches evidence despite enterprise CLI environment %j', async env => {
  const { calls, code, record } = await invoke('pages', { env });
  expect(code).toBe(0);
  expect(calls).toHaveLength(4);
  for (const call of calls) {
    expect(call.argv.slice(3)).toEqual(['--hostname', 'github.com']);
    expect(call.env).toBe(env);
  }
  for (const [index, review] of record.reviews.entries()) {
    expect(review.live.observation.uri).toBe(`https://api.github.com/repos/web-everything/web-everything/rulesets/${manifest().rulesets[index].id}`);
  }
});
it.each([['match', 0], ['diverged', 10], ['unknown', 20], ['bad-manifest', 2], ['bad-json', 2], ['missing', 2]])(
  'forge-bypass-review: A3 exit %s is %i', async (change, code) => {
    const r = await invoke(change); expect(r.code).toBe(code);
    if (code !== 2) { expect(r.stdout).toHaveLength(1); expect(r.record.at).toBe(AT); }
    else { expect(r.calls).toEqual([]); expect(r.stderr.join('')).toContain('bad-manifest'); }
  });
it.each([['--unknown'], ['--manifest='], ['1;2'], ['--manifest=a', '--manifest=b']])(
  'forge-bypass-review: A3 bad argv %j refuses before reads', async (...argv) => {
    const r = await invoke('match', { argv }); expect(r.code).toBe(2); expect(r.calls).toEqual([]);
  });
it('forge-bypass-review: A5 absent committed id is fetched and reconciled', async () => {
  const { code, calls, record } = await invoke('absent'); expect(code).toBe(10);
  expect(calls[2].argv[2]).toMatch(/rulesets\/24930207$/);
  expect(record.extension.findings).toEqual([{ ruleset: 24930207, kind: 'ruleset-missing' }]);
});
it('forge-bypass-review: A6 default runner kills a hanging local child and returns unknown within its deadline', async () => {
  const { main, createRunner } = await import('../forge-bypass-review.mjs');
  const { root, path } = fixture(), stdout = [], children = [];
  const script = join(root, 'hang.mjs'); writeFileSync(script, keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 1000 }));
  const runner = createRunner({ binary: process.execPath, prefix: [script], cwd: root,
    timeoutMs: 40, spawnChild: (...args) => { const child = spawn(...args); children.push(child); return child; } });
  const start = performance.now();
  try {
    const code = await main({ argv: [], manifestPath: path, cwd: root, env: {}, now: () => AT,
      runnerOptions: { binary: process.execPath, prefix: [script], cwd: root, timeoutMs: 40,
        spawnChild: (...args) => { const child = spawn(...args); children.push(child); return child; } },
      stdout: s => stdout.push(s), stderr: () => {} });
    expect(code).toBe(20); expect(performance.now() - start).toBeLessThan(5040);
    const record = JSON.parse(stdout.join(''));
    expect(record.extension.discovery).toEqual({ state: 'unreadable', reason: 'timeout' });
    expect(children.length).toBeGreaterThan(0); children.forEach(child => expect(child.signalCode).toBe('SIGKILL'));
    expect(await runner(['gh', 'api', 'inert'], { timeoutMs: 30000, env: {} })).toMatchObject({ timedOut: true });
  } finally { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }
}, 6000);
it('forge-bypass-review: A6 spawn failure is unknown, never success', async () => {
  const { createRunner } = await import('../forge-bypass-review.mjs');
  const { root } = fixture();
  const run = createRunner({ binary: join(root, 'missing'), prefix: [], cwd: root });
  expect(await run(['gh', 'api', 'inert'], { timeoutMs: 100, env: {} })).toMatchObject({ status: null, reason: 'spawn-error' });
});
it('forge-bypass-review: A6 raw bytes survive a UTF-8 character split between child chunks', async () => {
  const { createRunner } = await import('../forge-bypass-review.mjs');
  const { root } = fixture(), script = join(root, 'bytes.mjs');
  writeFileSync(script, 'process.stdout.write(Buffer.from([195])); setTimeout(() => process.stdout.write(Buffer.from([169])), 25);');
  const run = createRunner({ binary: process.execPath, prefix: [script], cwd: root });
  expect(await run(['gh', 'api', 'inert'], { timeoutMs: 1000, env: {} })).toEqual({ status: 0, stdout: 'é' });
});
it('forge-bypass-review: A6 oversized child output refuses with an operator fallback', async () => {
  const { main } = await import('../forge-bypass-review.mjs');
  const { root, path } = fixture(), script = join(root, 'oversized.mjs'), stdout = [], stderr = [];
  writeFileSync(script, keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 1000,
    prelude: 'process.stdout.write(Buffer.alloc(1048577, 120));' }));
  const code = await main({ argv: [], manifestPath: path, cwd: root, env: {}, now: () => AT,
    runnerOptions: { binary: process.execPath, prefix: [script], cwd: root },
    stdout: text => stdout.push(text), stderr: text => stderr.push(text) });
  expect(code).toBe(20); expect(stdout).toHaveLength(1);
  expect(JSON.parse(stdout[0]).extension.discovery).toEqual({ state: 'unreadable', reason: 'output-limit' });
  expect(stderr.join('')).toMatch(/operator must inspect.*re-run/);
});
it('forge-bypass-review: A6 invalid UTF-8 refuses rather than changing observation bytes', async () => {
  const { main } = await import('../forge-bypass-review.mjs');
  const { root, path } = fixture(), script = join(root, 'invalid-bytes.mjs'), stdout = [];
  writeFileSync(script, 'process.stdout.write(Buffer.from([91,34,128,34,93]));');
  const code = await main({ argv: [], manifestPath: path, cwd: root, env: {}, now: () => AT,
    runnerOptions: { binary: process.execPath, prefix: [script], cwd: root },
    stdout: text => stdout.push(text), stderr: () => {} });
  expect(code).toBe(20);
  const record = JSON.parse(stdout[0]);
  expect(record.extension.discovery).toEqual({ state: 'unreadable', reason: 'invalid-utf8' });
  const digest = createHash('sha256').update(Buffer.from([91, 34, 128, 34, 93])).digest('hex');
  record.reviews.forEach(review => expect(review.live.observation.digest.sha256).toBe(digest));
});
