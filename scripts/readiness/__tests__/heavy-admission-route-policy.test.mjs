// @vitest-environment node
import { beforeEach, afterEach, afterAll, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, symlinkSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import * as admission from '../heavy-admission.mjs';
import { testFilterArgs } from '../needs-git-route.mjs';
import { collectImportClosure } from '../../lib/import-closure.mjs';

const home = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  return fs.mkdtempSync(path.join(os.tmpdir(), 'route-policy-home-'));
});
vi.mock('node:os', async original => ({ ...await original(), homedir: () => home, userInfo: () => ({ homedir: home }) }));

let cwd;
const argv = ['npx', 'vitest', 'run', 'a.test.mjs'];
const local = { source: 'in-repo', why: 'under-test' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const policyFor = (remote = {}) => admission.resolveAdmissionPolicy({ platform: { remote: {
  enabled: true, mode: 'above-threshold', loadPerCoreThreshold: 0.6, ...remote,
} }, env: {}, checkoutRoot: home });
const handoff = (decide = () => ({ remote: false, reason: 'fixture' })) => ({ source: 'handoff', sha: 'abcdef012345', decide });
function file(code = "module.exports = { decideRemote: () => ({ remote: false, reason: 'A' }) };", mode = 0o644, path = join(cwd, 'policy.cjs')) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, code, { mode }); chmodSync(path, mode);
  return path;
}
const load = path => admission.loadRoutePolicy({ env: {}, path, uid: statSync(cwd).uid });
const decide = (routePolicy, extra = {}) => admission.decideRemote({ policy: policyFor(), loadPerCore: 0.1, argv, cwd, env: {}, routePolicy, ...extra });
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'route-policy-')); admission.resetRoutePolicyCache?.(); });
afterEach(() => { admission.resetRoutePolicyCache?.(); vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(cwd, { recursive: true, force: true }); });
afterAll(() => rmSync(home, { recursive: true, force: true }));

it('P1 loads a trusted policy and reports its sha256', () => {
  const path = file(); const result = load(path);
  expect(result.source).toBe('handoff');
  expect(result.sha).toMatch(/^[0-9a-f]{12}$/);
  expect(result.sha).toBe(sha(readFileSync(path)));
  expect(result.decide().reason).toBe('A');
});
it.each([0o666, 0o620])('P2 refuses writable mode %s', mode => {
  expect(load(file(undefined, mode))).toEqual({ source: 'in-repo', why: 'writable' });
});
it('P2 refuses a missing file', () => expect(load(join(cwd, 'missing.cjs'))).toEqual({ source: 'in-repo', why: 'missing' }));
it('P2 refuses a directory', () => expect(load(cwd)).toEqual({ source: 'in-repo', why: 'not-regular' }));
it('P2 refuses a symlink', () => {
  const path = join(cwd, 'link.cjs'); symlinkSync(file(), path);
  expect(load(path)).toEqual({ source: 'in-repo', why: 'not-regular' });
});
it('P2 refuses another owner', () => {
  expect(admission.loadRoutePolicy({ env: {}, path: file(), uid: statSync(cwd).uid + 1 })).toEqual({ source: 'in-repo', why: 'not-owner' });
});
it('P2 contains a load exception', () => expect(load(file("throw Error('fixture');"))).toEqual({ source: 'in-repo', why: 'load-failed' }));
it.each(['{ decideRemote: 1 }', '{}', 'null', '42', "'text'"])('exports %s has no-decide', value => {
  expect(load(file(`module.exports = ${value};`))).toEqual({ source: 'in-repo', why: 'no-decide' });
});
it('unreadable-file fails closed without throwing', () => {
  expect(load(file(undefined, 0o000))).toEqual({ source: 'in-repo', why: expect.stringMatching(/^(load-failed|missing)$/) });
});
it.each([{ VITEST: 'true' }, { WE_UNDER_TEST: '1' }, { NODE_TEST_CONTEXT: 'child' }, { CI: 'true' }])('P3 skips all IO under %j', env => {
  expect(admission.loadRoutePolicy({ env, path: join(cwd, 'absent'), uid: statSync(cwd).uid })).toEqual(local);
});
function defaultFile(code) {
  for (const key of ['VITEST', 'WE_UNDER_TEST', 'NODE_TEST_CONTEXT', 'CI']) vi.stubEnv(key, '');
  return file(code, 0o644, join(home, 'workspace/.operations/handoff/delivery/heavy-admission/remote-route-policy.cjs'));
}
it('P4 caches only the no-argument call', () => {
  defaultFile(); const first = admission.loadRoutePolicy();
  expect(first.source).toBe('handoff');
  expect(admission.loadRoutePolicy()).toBe(first);
  expect(load(file())).not.toBe(first);
  expect(admission.loadRoutePolicy()).toBe(first);
});
it('reload-after-policy-replacement', () => {
  const path = defaultFile(); const first = admission.loadRoutePolicy();
  file("module.exports = { decideRemote: () => ({ remote: false, reason: 'B' }) };", 0o644, path);
  admission.resetRoutePolicyCache(); const second = admission.loadRoutePolicy();
  expect(first.decide().reason).toBe('A'); expect(second.decide().reason).toBe('B');
  expect(second.sha).toBe(sha(readFileSync(path))); expect(second.sha).not.toBe(first.sha);
});
it('reported-sha-identifies-executed-policy', () => {
  for (const marker of ['A', 'B']) {
    const path = file(`module.exports = { decideRemote: () => ({ remote: false, reason: '${marker}' }) };`);
    const loaded = load(path);
    expect(loaded.decide().reason).toBe(marker); expect(loaded.sha).toBe(sha(readFileSync(path)));
  }
});
it('changed-during-load fails closed', () => {
  const path = file("require('node:fs').appendFileSync(__filename, '\\n// changed'); module.exports = { decideRemote() {} };");
  expect(load(path)).toEqual({ source: 'in-repo', why: 'changed-during-load' });
});

const enabled = 'remote.enabled=true (platform)';
const rows = [
  [false, 'above-threshold', 0.9, false, 'remote.enabled=false (platform)'],
  [false, 'always', 0.9, false, 'remote.enabled=false (platform)'],
  [true, 'always', NaN, true, `${enabled}; mode=always`],
  [true, 'always', 0.1, true, `${enabled}; mode=always`],
  ...[argv, ['npm', 'run', 'test:unit']].flatMap(args => [
    [true, 'above-threshold', NaN, false, `${enabled}; load-unreadable`, args],
    [true, 'above-threshold', 0.1, false, `${enabled}; loadPerCore=0.1 <= 0.6`, args],
    [true, 'above-threshold', 0.6, false, `${enabled}; loadPerCore=0.6 <= 0.6`, args],
    [true, 'above-threshold', 0.9, true, `${enabled}; loadPerCore=0.9 > 0.6`, args],
  ]),
];
it.each(rows)('P5 frozen in-repo parity enabled=%s mode=%s load=%s', (enabled, mode, loadPerCore, remote, reason, args = argv) => {
  expect(decide(local, { policy: policyFor({ enabled, mode }), loadPerCore, argv: args })).toEqual({ remote, reason });
});
it('P6 passes classification and selection helpers, without finish', () => {
  const fn = vi.fn(() => ({ remote: true, reason: 'x' })); const policy = policyFor(); const env = {};
  expect(decide(handoff(fn), { policy, env })).toEqual({ remote: true, reason: 'x' });
  const input = fn.mock.calls[0][0];
  expect(input).toMatchObject({ policy, loadPerCore: 0.1, argv, env });
  expect(input).not.toHaveProperty('finish');
  expect(input.kindOf(['npm', 'run', 'test:unit'])).toBe('FULL');
  const targets = ['npx', 'vitest', 'run', 'a.test.mjs', 'b.test.mjs'];
  expect(input.targetsOf(targets)).toEqual(testFilterArgs(targets));
});
it('P7 WE applies needs-git to the handoff remote answer', () => {
  writeFileSync(join(cwd, 'git.test.mjs'), "import { execFileSync } from 'node:child_process'; execFileSync('git', ['ls-files']);");
  expect(decide(handoff(() => ({ remote: true, reason: 'x' })), { argv: ['npx', 'vitest', 'run', 'git.test.mjs'] })).toMatchObject({ remote: false, needsGit: true });
});
it.each([
  ['throw', () => { throw Error('fixture'); }],
  ['bad-shape', () => ({ remote: 'yes', reason: 'x' })],
  ['bad-shape', () => null],
  ['bad-shape', () => ({ remote: true })],
])('P8 rejects %s and reports the per-call fallback', (why, fn) => {
  const log = vi.fn();
  expect(decide(handoff(fn), { log })).toEqual(decide(local));
  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(`heavy-admission: route-policy=handoff abcdef012345 rejected (${why}); in-repo used\n`);
  log.mockClear(); decide(handoff(fn), { log, env: { WE_UNDER_TEST: '1' } });
  expect(log).not.toHaveBeenCalled();
});
const run = (routePolicy, log) => admission.runWithRemoteDecision({ argv, policy: policyFor(), cwd, env: {}, host: 'fixture-host',
  clock: () => 1000, lockRoot: join(cwd, 'locks'), loadPerCore: () => 0.1, hostOverloaded: () => false,
  routePolicy, log, remoteExec: () => { throw Error('unexpected remote execution'); },
});
it.each([
  [handoff(), 'handoff abcdef012345'],
  [{ source: 'in-repo', why: 'missing' }, 'in-repo (missing)'],
  [local, null],
])('P9 logs only the selected policy source %j', async (routePolicy, expected) => {
  const log = vi.fn(); expect(await run(routePolicy, log)).toEqual({ handled: false });
  const lines = log.mock.calls.map(([s]) => s).filter(s => s.includes('route-policy='));
  expect(lines).toEqual(expected ? [`heavy-admission: route-policy=${expected}\n`] : []);
});
it('interleaved-runs-preserve-policy-provenance', async () => {
  const a = vi.fn(), b = vi.fn();
  await Promise.all([run(handoff(), a), run({ source: 'in-repo', why: 'missing' }, b)]);
  expect(a.mock.calls.flat().filter(s => s.includes('route-policy='))).toEqual(['heavy-admission: route-policy=handoff abcdef012345\n']);
  expect(b.mock.calls.flat().filter(s => s.includes('route-policy='))).toEqual(['heavy-admission: route-policy=in-repo (missing)\n']);
});
it('handoff-then-in-repo-without-reset', async () => {
  await run(handoff(), vi.fn()); const log = vi.fn(); await run({ source: 'in-repo', why: 'missing' }, log);
  expect(log.mock.calls.flat().filter(s => s.includes('route-policy='))).toEqual(['heavy-admission: route-policy=in-repo (missing)\n']);
});
it('P11 the loader adds no static import closure dependency', () => {
  // Exercise the shipped function as a fixture; no checkout scanning or host paths.
  const path = join(cwd, 'entry.mjs'); writeFileSync(path, 'export function base() {}');
  const base = collectImportClosure({ root: cwd, entries: ['entry.mjs'] });
  writeFileSync(path, admission.loadRoutePolicy.toString());
  const next = collectImportClosure({ root: cwd, entries: ['entry.mjs'] });
  expect(next.complete).toBe(true); expect(next.files).toEqual(base.files);
});
