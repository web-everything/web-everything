import { afterEach, beforeEach, expect, it } from 'vitest';
import { writeFileSync, readFileSync, readdirSync, rmSync, renameSync, mkdirSync, chmodSync, utimesSync, symlinkSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { fixture, seed } from './fixtures/backlog-extra-fixture.mjs';
let f;
beforeEach(() => { f = fixture(); });
afterEach(() => { f.cleanup(); });
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');

it('T6 loadBacklog lists an extra-dir item with its owner', () => {
  writeFileSync(join(f.extra, '9001-demo.md'), seed());
  expect(f.load()).toEqual([expect.objectContaining({ id: '9001-demo', ownerDir: f.extra })]);
});
it('T7 default fixture output is unchanged with config empty or extras unset', () => {
  writeFileSync(join(f.primary, '9001-demo.md'), seed());
  const before = f.load({ WE_BACKLOG_EXTRA_DIRS: undefined, WE_BACKLOG_INDEX: '0' });
  expect(before).toEqual([{"kind":"story","size":2,"status":"open","dateOpened":"2026-07-01","id":"9001-demo","num":"9001","slug":"demo","title":"Demo","summary":"Body.","details":"<p>Body.</p>\n","raisedBy":[],"blockers":[],"projectPending":false,"humanGated":false,"humanGateKnownKind":false,"humanSetupPending":false,"tier":"A","stopTheWorld":false,"filler":false,"batchable":true,"openBlockers":[],"notBatchableReason":null,"unshapedNoScope":true,"activeBatchable":false,"sliceable":false,"splittable":false,"batchCost":2,"locusAuthored":false,"locus":"webeverything","hasCta":true,"dependents":[],"directUnblocks":0,"transitiveUnblocks":0,"unblocksToReady":0,"leverageScore":0,"children":[],"openChildCount":0,"buildState":{"state":"open"}}]);
  expect(f.load({ WE_BACKLOG_EXTRA_DIRS: '' })).toEqual(before);
  expect(before[0]).not.toHaveProperty('ownerDir');
});
it('T8a queue sees extras and returns exactly the primary card row', () => {
  const path = join(f.primary, '9001-demo.md'); writeFileSync(path, seed());
  const primary = f.run(['build-queue', `--backlog-dir=${f.primary}`], { WE_BACKLOG_EXTRA_DIRS: '' });
  expect(primary.code).toBe(0); expect(primary.json.queue).toHaveLength(1);
  renameSync(path, join(f.extra, '9001-demo.md'));
  const extra = f.run(['build-queue', `--backlog-dir=${f.primary}`]);
  expect(extra.code).toBe(0); expect(extra.json.queue).toEqual(primary.json.queue);
});
it.each(['active', 'preparing'])('T1 CLI claims an extra item as %s and resolves it in place', as => {
  const path = join(f.extra, '9001-demo.md'); writeFileSync(path, seed());
  const claim = f.run(['claim', '9001', `--as=${as}`]);
  expect(claim.code, JSON.stringify(claim)).toBe(0); expect(claim.json.file).toBe('extra/9001-demo.md');
  expect(readFileSync(path, 'utf8')).toContain(`status: ${as}\n`);
  expect(readFileSync(path, 'utf8')).toContain('dateStarted: "2026-12-12"');
  if (as === 'preparing') {
    const before = sha(path), refused = f.run(['resolve', '9001']);
    expect(refused.code).toBe(1); expect(refused.json.error).toMatch(/only an in-flight/); expect(sha(path)).toBe(before);
    writeFileSync(path, seed('active'));
  }
  const res = f.run(['resolve', '9001']);
  expect(res.code, JSON.stringify(res)).toBe(0); expect(res.json.file).toBe('extra/9001-demo.md');
  expect(readFileSync(path, 'utf8')).toContain('status: resolved\n');
  expect(readdirSync(f.primary)).toEqual([]);
});
it.each(['same-dir', 'cross-dir', 'same-name'])('T12 CLI refuses %s ambiguity with unchanged bytes', mode => {
  const a = join(f.primary, '9001-demo.md'), b = join(mode === 'same-dir' ? f.primary : f.extra, mode === 'same-name' ? '9001-demo.md' : '9001-other.md');
  writeFileSync(a, seed('active')); writeFileSync(b, seed('active')); const before = [sha(a), sha(b)];
  for (const verb of ['claim', 'resolve']) {
    const res = f.run([verb, '9001']); expect(res.code).toBe(1); expect(res.json.error).toMatch(/ambiguous/);
    expect([sha(a), sha(b)]).toEqual(before);
  }
});
it.each(['release', 'unresolve', 'close', 'reopen'])('T17 %s keeps its primary-only not-found boundary', verb => {
  const path = join(f.extra, '9001-demo.md'); writeFileSync(path, seed('active')); const before = sha(path);
  const res = f.run([verb, '9001', '--force', '--reason=fixture']);
  expect(res.code).toBe(1); expect(res.json.error).toBe('no backlog item #9001 on disk'); expect(sha(path)).toBe(before);
});
it('T17 CLI refuses an extra epic with a primary open child; force retains its existing behavior', () => {
  const path = join(f.extra, '9001-demo.md'); writeFileSync(path, seed('active', 'kind: epic\n'));
  writeFileSync(join(f.primary, '9002-child.md'), seed('parked', 'parent: "9001"\n'));
  const before = sha(path), res = f.run(['resolve', '9001']);
  expect(res.code).toBe(1); expect(res.json.error).toMatch(/open child/); expect(sha(path)).toBe(before);
  expect(f.run(['resolve', '9001', '--force']).code).toBe(0);
});
it('T17 CLI reconciles extra scope against changed files in the WE clone', () => {
  const path = join(f.extra, '9001-demo.md'); writeFileSync(path, seed('active', 'scope: ["we:scripts/example.mjs"]\n'));
  const res = f.run(['resolve', '9001'], { FIXTURE_DIFF: 'src/backlog.njk\n' });
  expect(res.code).toBe(1); expect(res.json.error).toMatch(/scope/);
  const forced = f.run(['resolve', '9001', '--force'], { FIXTURE_DIFF: 'src/backlog.njk\n' });
  expect(forced.code).toBe(0); expect(forced.json.file).toBe('extra/9001-demo.md');
});
it.each(['claim', 'resolve'])('T18 CLI %s refuses read-only extra dirs, preserving bytes', verb => {
  const path = join(f.extra, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active')); const before = sha(path);
  chmodSync(f.extra, 0o555);
  try {
    const res = f.run([verb, '9001']); expect(res.code).toBe(1); expect(res.json.error).toContain('extra-dir-unwritable'); expect(sha(path)).toBe(before);
  } finally { chmodSync(f.extra, 0o755); }
});
it.each(['claim', 'resolve'])('T18 CLI %s preserves the lane guard for extras under a primary checkout', verb => {
  const primaryExtra = join(f.temp, 'workspace/frontierui/backlog'); mkdirSync(primaryExtra, { recursive: true });
  const path = join(primaryExtra, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active')); const before = sha(path);
  const res = f.run([verb, '9001'], { WE_BACKLOG_EXTRA_DIRS: primaryExtra });
  expect(res.code).toBe(1); expect(res.json.error).toMatch(/PRIMARY checkout/); expect(sha(path)).toBe(before);
});
it('T11 enabled queue and loader caches refresh for extras added, removed, reordered and files added, edited, deleted', () => {
  const second = join(f.temp, 'second'); mkdirSync(second);
  const a = join(f.extra, '9001-demo.md'), b = join(second, '9001-demo.md');
  writeFileSync(a, seed('open', '', 'AAAA')); writeFileSync(b, seed('open', '', 'BBBB'));
  const check = (dirs, titles) => {
    const env = { WE_BACKLOG_EXTRA_DIRS: dirs.join(delimiter) };
    const out = f.run(['build-queue', `--backlog-dir=${f.primary}`], env);
    expect(out.code, JSON.stringify(out)).toBe(0);
    expect(out.json.queue.map(r => r.title).sort()).toEqual([...titles].sort());
    expect(f.load(env).map(r => r.title).sort()).toEqual([...titles].sort());
  };
  check([], []); check([f.extra], ['AAAA']); check([], []);
  check([f.extra, second], ['AAAA']); check([second, f.extra], ['BBBB']);
  const newer = join(f.extra, '9002-new.md'); writeFileSync(newer, seed('open', '', 'Newer'));
  utimesSync(a, 1000000000, 1000000000); utimesSync(newer, 1000009000, 1000009000);
  check([f.extra], ['AAAA', 'Newer']);
  writeFileSync(a, seed('open', '', 'EDIT')); utimesSync(a, 1000001000, 1000001000);
  check([f.extra], ['EDIT', 'Newer']); rmSync(newer); check([f.extra], ['EDIT']);
});
it('diagnostics are one stderr warning and never corrupt JSON stdout', () => {
  const res = f.run(['build-queue'], { WE_BACKLOG_EXTRA_DIRS: join(f.temp, 'missing') });
  expect(res.code).toBe(0); expect(res.json.queue).toEqual([]);
  expect(res.stderr.split('\n').filter(line => line.startsWith('backlog-dirs:'))).toHaveLength(1);
});

it('S1 audit: the duplicate-ID gate sees identical filenames while listing keeps the primary copy', () => {
  writeFileSync(join(f.primary, '9001-demo.md'), seed('open', '', 'Primary'));
  writeFileSync(join(f.extra, '9001-demo.md'), seed('open', '', 'Shadow'));
  expect(f.load().map(item => item.title)).toEqual(['Primary']);
  expect(f.validate()).toEqual([expect.stringContaining('Backlog id #9001 is used by both')]);
});

it.each(['claim', 'resolve'])('S1 audit: CLI %s refuses an incomplete extra directory set before writing', verb => {
  const path = join(f.primary, '9001-demo.md'); writeFileSync(path, seed(verb === 'claim' ? 'open' : 'active'));
  const before = sha(path), unreadable = join(f.temp, 'not-a-directory'); writeFileSync(unreadable, 'file');
  for (const extra of [unreadable, join(f.temp, 'missing')]) {
    const res = f.run([verb, '9001'], { WE_BACKLOG_EXTRA_DIRS: extra });
    expect(res.code).toBe(1); expect(res.json.error).toMatch(/backlog-dirs-incomplete/); expect(sha(path)).toBe(before);
  }
});

it('S1 audit: CLI full-slug resolve refuses a cross-directory ID collision', () => {
  const a = join(f.primary, '9001-demo.md'), b = join(f.extra, '9001-other.md');
  writeFileSync(a, seed('active')); writeFileSync(b, seed('active')); const before = [sha(a), sha(b)];
  const res = f.run(['resolve', '9001-demo']);
  expect(res.code).toBe(1); expect(res.json.error).toMatch(/ambiguous/); expect([sha(a), sha(b)]).toEqual(before);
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

it.each(['queued', 'prepare-held'])('S1 fix: a symlinked extra directory retains its owning checkout %s guard', guard => {
  const owner = join(f.temp, 'owner'), backlog = join(owner, 'backlog');
  const state = join(owner, '.claude/skills/batch-backlog-items');
  mkdirSync(backlog, { recursive: true }); mkdirSync(state, { recursive: true });
  const alias = join(f.temp, 'backlog-alias'); symlinkSync(backlog, alias, 'dir');
  const card = join(backlog, '9001-demo.md'); writeFileSync(card, seed());
  writeFileSync(join(state, 'queued.json'), JSON.stringify({ queued: guard === 'queued' ? [{ num: '9001', at: '2026-12-12T11:00:00Z', lane: 'lane-fixture' }] : [] }));
  writeFileSync(join(state, 'prepare-hold.json'), JSON.stringify({ holds: guard === 'prepare-held' ? [{ num: '9001', holder: 'fixture-session', leaseUntil: '2026-12-12T13:00:00Z' }] : [] }));
  // Conflicting empty sidecars beside the alias must not override the owner's evidence.
  const aliasState = join(f.temp, '.claude/skills/batch-backlog-items'); mkdirSync(aliasState, { recursive: true });
  writeFileSync(join(aliasState, 'queued.json'), '{"queued":[]}');
  writeFileSync(join(aliasState, 'prepare-hold.json'), '{"holds":[]}');
  const before = sha(card), res = f.run(['claim', '9001'], { WE_BACKLOG_EXTRA_DIRS: alias });
  expect(res.code, JSON.stringify(res)).toBe(1);
  expect(res.json.error).toContain(guard === 'queued' ? 'is queued' : 'is prepare-held by fixture-session');
  expect(sha(card)).toBe(before);
});
