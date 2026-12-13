import { afterEach, beforeEach, expect, it } from 'vitest';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fixture, seed } from './fixtures/backlog-extra-fixture.mjs';
import { scopedScanFiles } from '../lib/repo-scan-tests.mjs';
let f;
beforeEach(() => { f = fixture(); });
afterEach(() => { f.cleanup(); });
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');

it('FIX-A D2: CLI checks the dirty file under --backlog-dir in its owning Git directory', () => {
  f.cleanup(); f = fixture({ statusGit: true });
  const repo = join(f.temp, 'git-checkout'), backlog = join(repo, 'backlog'); mkdirSync(backlog, { recursive: true });
  const env = { PATH: process.env.PATH, HOME: join(f.temp, 'home'), TMPDIR: f.temp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(f.temp, 'no-global-config'),
    GIT_AUTHOR_DATE: '2026-12-12T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-12T12:00:00Z' };
  const git = args => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  git(['init', '--quiet']); git(['config', 'user.name', 'Fixture']);
  git(['config', 'user.email', ['fixture', 'invalid.test'].join(String.fromCharCode(64))]); git(['config', 'commit.gpgsign', 'false']);
  const card = join(backlog, '9001-demo.md'); writeFileSync(card, seed());
  git(['add', '--', 'backlog/9001-demo.md']); git(['commit', '--quiet', '-m', 'fixture']);
  writeFileSync(card, seed() + '\nModified before claim.\n');
  const before = sha(card), res = f.run(['claim', '9001', `--backlog-dir=${backlog}`], { WE_BACKLOG_EXTRA_DIRS: '' });
  expect(res.code, JSON.stringify(res)).toBe(1); expect(res.json.error).toMatch(/has uncommitted edits/);
  expect(res.json.error).not.toContain('extra-dirs-locked'); expect(sha(card)).toBe(before);
});

it.each(['claim', 'resolve'])('FIX-A L3: CLI %s refuses locked extras without changing the primary', verb => {
  const card = join(f.primary, '9001-demo.md'); writeFileSync(card, seed(verb === 'claim' ? 'open' : 'active'));
  const before = sha(card), res = f.run([verb, '9001']);
  expect(res.code).toBe(1); expect(res.json.error).toMatch(/backlog-dirs-incomplete: extra-dirs-locked/); expect(sha(card)).toBe(before);
});

it('FIX-A L4: loader and cold and warm CLI listings ignore locked extras with one diagnostic per process', () => {
  writeFileSync(join(f.primary, '9001-demo.md'), seed()); writeFileSync(join(f.extra, '9002-other.md'), seed());
  expect(f.load()).toEqual(f.load({ WE_BACKLOG_EXTRA_DIRS: '' }));
  const baseline = f.run(['build-queue'], { WE_BACKLOG_EXTRA_DIRS: '' }); expect(baseline.code).toBe(0);
  expect(baseline.stderr).not.toContain('backlog-dirs:');
  for (const overrides of [{ WE_BUILD_QUEUE_CACHE: '0' }, {}]) {
    const res = f.run(['build-queue'], overrides); expect(res.code).toBe(0); expect(res.json).toEqual(baseline.json);
    const notices = res.stderr.split('\n').filter(line => line.startsWith('backlog-dirs:'));
    expect(notices).toHaveLength(1); expect(notices[0]).toContain('extra-dirs-locked');
  }
});

it('FIX-A L4b: standalone loader emits exactly one source-only lock notice', () => {
  const res = f.load({}, { withStderr: true });
  expect(res.stderr.split('\n').filter(line => line.startsWith('backlog-dirs:'))).toEqual(['backlog-dirs: extra-dirs-locked (env)']);
});

// @repo-scanning-test scope=files — all inspected sources are copied into the temporary fixture.
function walk(root) {
  const files = scopedScanFiles(['scripts/backlog.mjs', 'src/_data/backlog.js', 'scripts/operations/claim-io.mjs',
    'scripts/operations/resolve-io.mjs', 'scripts/operations/operation-bindings.mjs', 'scripts/operations/operator-why-io.mjs',
    'scripts/operations/stale-state-io.mjs', 'scripts/lib/pr-state-io.mjs']);
  return files.map(file => [file, readFileSync(join(root, file), 'utf8')]);
}
it('FIX-A L5: production reader factories and their callers never opt in to extras', () => {
  for (const [file, source] of walk(f.root)) {
    expect(source, file).not.toMatch(/allowExtras\s*:\s*true/);
    if (!['scripts/operations/claim-io.mjs', 'scripts/operations/resolve-io.mjs'].includes(file)) expect(source, file).not.toContain('allowExtras');
  }
});

it('T7 default fixture output is unchanged with config empty or extras unset', () => {
  writeFileSync(join(f.primary, '9001-demo.md'), seed());
  const before = f.load({ WE_BACKLOG_EXTRA_DIRS: undefined, WE_BACKLOG_INDEX: '0' });
  expect(before).toEqual([{"kind":"story","size":2,"status":"open","dateOpened":"2026-07-01","id":"9001-demo","num":"9001","slug":"demo","title":"Demo","summary":"Body.","details":"<p>Body.</p>\n","raisedBy":[],"blockers":[],"projectPending":false,"humanGated":false,"humanGateKnownKind":false,"humanSetupPending":false,"tier":"A","stopTheWorld":false,"filler":false,"batchable":true,"openBlockers":[],"notBatchableReason":null,"unshapedNoScope":true,"activeBatchable":false,"sliceable":false,"splittable":false,"batchCost":2,"locusAuthored":false,"locus":"webeverything","hasCta":true,"dependents":[],"directUnblocks":0,"transitiveUnblocks":0,"unblocksToReady":0,"leverageScore":0,"children":[],"openChildCount":0,"buildState":{"state":"open"}}]);
  expect(f.load({ WE_BACKLOG_EXTRA_DIRS: '' })).toEqual(before);
  expect(before[0]).not.toHaveProperty('ownerDir');
});
it.each(['release', 'unresolve', 'close', 'reopen'])('T17 %s keeps its primary-only not-found boundary', verb => {
  const path = join(f.extra, '9001-demo.md'); writeFileSync(path, seed('active')); const before = sha(path);
  const res = f.run([verb, '9001', '--force', '--reason=fixture']);
  expect(res.code).toBe(1); expect(res.json.error).toBe('no backlog item #9001 on disk'); expect(sha(path)).toBe(before);
});
it('diagnostics are one stderr warning and never corrupt JSON stdout', () => {
  const res = f.run(['build-queue'], { WE_BACKLOG_EXTRA_DIRS: join(f.temp, 'missing') });
  expect(res.code).toBe(0); expect(res.json.queue).toEqual([]);
  expect(res.stderr.split('\n').filter(line => line.startsWith('backlog-dirs:'))).toHaveLength(1);
});

it.each(['claim', 'resolve'])('S1 audit: CLI %s refuses an incomplete extra directory set before writing', verb => {
  const path = join(f.primary, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
  const before = sha(path), unreadable = join(f.temp, 'not-a-directory'); writeFileSync(unreadable, 'file');
  for (const extra of [unreadable, join(f.temp, 'missing')]) {
    const res = f.run([verb, '9001'], { WE_BACKLOG_EXTRA_DIRS: extra });
    expect(res.code).toBe(1); expect(res.json.error).toMatch(/backlog-dirs-incomplete/); expect(sha(path)).toBe(before);
  }
});

it.each(['missing', 'extra'])('S1 fix: primary YAML ownerDir pointing at %s cannot bypass the never-build tier', target => {
  const ownerDir = target === 'missing' ? join(f.temp, 'missing-owner') : f.extra;
  writeFileSync(join(f.primary, '9001-demo.md'), seed('open', `tier: "won't"\nownerDir: ${JSON.stringify(ownerDir)}\n`));
  if (target === 'extra') writeFileSync(join(f.extra, '9001-demo.md'), seed());
  const res = f.run(['build-queue', `--backlog-dir=${f.primary}`]);
  expect(res.code, JSON.stringify(res)).toBe(0);
  expect(res.json.queue).toEqual([]);
  expect(f.load()[0]).not.toHaveProperty('ownerDir');
});

it.each(['ENOENT', 'EACCES', 'EIO'])('S1 fix: a tier source read failure (%s) refuses the queue with a named recovery', code => {
  const card = join(f.primary, '9001-demo.md');
  writeFileSync(card, seed('open', 'tier: "won\'t"\n'));
  const preload = join(f.temp, 'tier-read-failure.mjs'), marker = join(f.temp, 'tier-read-attempt');
  // Let the real loader read the card, then fail the queue's raw-tier recovery read.
  writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const read = fs.readFileSync;
let reads = 0;
fs.readFileSync = function(path, ...args) {
  if (String(path) === ${JSON.stringify(card)} && ++reads === 2) {
    fs.writeFileSync(${JSON.stringify(marker)}, ${JSON.stringify(code)});
    throw Object.assign(new Error('fixture tier read unavailable'), { code: ${JSON.stringify(code)} });
  }
  return read.call(this, path, ...args);
};
syncBuiltinESMExports();
`);
  const res = f.run(['build-queue', `--backlog-dir=${f.primary}`], {
    NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`, WE_BACKLOG_INDEX: '0', WE_BUILD_QUEUE_CACHE: '0',
  });
  expect(readFileSync(marker, 'utf8')).toBe(code);
  expect(res.code).toBe(1);
  expect(res.json).toMatchObject({ ok: false, error: expect.stringMatching(/build-queue-tier-unreadable.*9001-demo.*restore.*retry/i) });
  expect(res.json).not.toHaveProperty('queue');
});
