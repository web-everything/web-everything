// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanTestTampering } from '../../lib/pr-merge-gate.mjs';
import { assignByTime, balanceRatio, predictedBalance, staleRatio, median, ambiguousFilters, timingsFromReports, parseShardArg, listUnitTestFiles, listTestFiles, loadTimings, assertTimingKeys, formatUpdatedTimings, REPO_ROOT } from '../shard-assign.mjs';

beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'true');
  vi.stubEnv('GITHUB_WORKFLOW', 'Refresh CI test timings');
});
afterEach(() => vi.unstubAllEnvs());

describe('shard-assign — balance by measured time (card 11)', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f'];
  const timings = { a: 60, b: 30, c: 30, d: 20, e: 10, f: 10 };

  it('puts every file in exactly one shard', () => {
    const shards = assignByTime(files, timings, 3);
    const flat = shards.flat();
    expect(flat.sort()).toEqual([...files].sort());
  });

  it('keeps shard loads within the heaviest single file of each other', () => {
    const shards = assignByTime(files, timings, 3);
    const loads = shards.map((s) => s.reduce((n, f) => n + timings[f], 0));
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(Math.max(...Object.values(timings)));
    expect(Math.max(...loads)).toBe(60); // 160 total / 3 shards, the 60s file alone is the floor
  });

  it('is deterministic and independent of input order', () => {
    expect(assignByTime([...files].reverse(), timings, 3)).toEqual(assignByTime(files, timings, 3));
  });

  it('assigns an unknown file exactly once using its suite median', () => {
    const timings = { a: 9, b: 5, c: 1 };
    const files = ['a', 'b', 'c', 'new'];
    const shards = assignByTime(files, timings, 2);
    expect(median(Object.values(timings))).toBe(5);
    expect(shards).toEqual([['a', 'c'], ['b', 'new']]);
    expect(shards).toEqual(assignByTime(files, { ...timings, new: 5 }, 2));
    expect(shards.flat().filter(file => file === 'new')).toHaveLength(1);
    expect(shards.flat().sort()).toEqual([...files].sort());
  });

  it('more shards than files leaves extra shards empty, not erroring', () => {
    expect(assignByTime(['a'], { a: 1 }, 3).filter((s) => s.length === 0).length).toBe(2);
  });

  it('rejects a bad shard count', () => {
    expect(() => assignByTime(files, timings, 0)).toThrow();
  });
});

describe('shard-assign — vitest substring-filter guard', () => {
  it('flags a filter that is a substring of another test path', () => {
    expect(ambiguousFilters(['x/a.test.ts'], ['x/a.test.ts', 'x/a.test.tsx'])).toEqual([['x/a.test.ts', 'x/a.test.tsx']]);
    expect(ambiguousFilters(['x/a.test.ts'], ['x/a.test.ts', 'x/b.test.ts'])).toEqual([]);
  });
});

describe('shard-assign — timings from vitest json reports', () => {
  it('rejects report filenames outside the checkout instead of storing parent-traversing keys', () => {
    const report = { testResults: [{ name: '/other-checkout/a.test.mjs', startTime: 0, endTime: 1000 }] };
    expect(() => timingsFromReports([report], '/repo')).toThrow(/repository-relative/);
  });

  it.each(['/absolute.test.mjs', '../outside.test.mjs', 'a/../../outside.test.mjs', 'C:/checkout/a.test.mjs', 'a\\b.test.mjs'])('rejects nonportable persisted timing key %s in the shared standards guard and writer', (key) => {
    const unit = { [key]: 1 };
    expect(() => assertTimingKeys({ unit })).toThrow(/repository-relative/);
    expect(() => formatUpdatedTimings({ unit: {}, soak: {} }, 'unit', unit)).toThrow(/repository-relative/);
    expect(() => assertTimingKeys({ soak: unit })).toThrow(/repository-relative/);
    expect(() => assertTimingKeys({ integration: unit })).toThrow(/repository-relative/);
  });

  it('maps absolute names to repo-relative seconds, keeping the largest sample', () => {
    const root = '/repo';
    const r1 = { testResults: [{ name: '/repo/a/x.test.mjs', startTime: 0, endTime: 2500 }] };
    const r2 = { testResults: [{ name: '/repo/a/x.test.mjs', startTime: 0, endTime: 1000 }, { name: '/repo/b.test.ts', startTime: 10, endTime: 510 }] };
    expect(timingsFromReports([r1, r2], root)).toEqual({ 'a/x.test.mjs': 2.5, 'b.test.ts': 0.5 });
  });

  it('parses --shard=i/N and rejects a bad index', () => {
    expect(parseShardArg(['--shard=2/4'])).toEqual({ shard: 2, total: 4 });
    expect(() => parseShardArg(['--shard=5/4'])).toThrow();
  });
});


/** Timed tests that no blocking suite finds and that no line of removed-tests.json accounts for. */
const unfoundTimed = (timings, suiteFiles, removed) =>
  Object.keys(timings).filter((file) => !suiteFiles.has(file) && !Object.hasOwn(removed, file));

// Folder by folder without regard to case, so that macOS and Linux answer the same.
function existsInAnyCase(root, file) {
  let found = [root];
  for (const part of file.split('/')) {
    found = found.flatMap((dir) => {
      try {
        return readdirSync(dir).filter((name) => name.toLowerCase() === part.toLowerCase()).map((name) => join(dir, name));
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
        throw error; // unreadable is not the same as absent
      }
    });
  }
  return found.length > 0;
}

/** Why a line of removed-tests.json is refused. */
function removedTestProblems(removed, timings, suiteFiles, root = REPO_ROOT) {
  return Object.entries(removed).flatMap(([file, line]) => {
    try { assertTimingKeys({ unit: { [file]: 0 } }); } catch { return [`${file}: not a path inside the repository`]; }
    const { reason, replacedBy } = line ?? {};
    if (typeof reason !== 'string' || !reason.trim() || (replacedBy !== null && typeof replacedBy !== 'string')) {
      return [`${file}: the line needs "reason" and "replacedBy" (a test path, or null if the tested code is gone)`];
    }
    // Only while the file is still timed: a replacement may itself be moved or deleted later.
    if (Object.hasOwn(timings, file) && replacedBy !== null && !suiteFiles.has(replacedBy)) {
      return [`${file}: no blocking suite finds its replacement ${replacedBy}`];
    }
    return existsInAnyCase(root, file) ? [`${file}: the file is still there; remove its line`] : [];
  });
}

const removedTests = () => JSON.parse(readFileSync(new URL('../removed-tests.json', import.meta.url), 'utf8'));

// Keep the exception checks in the same call as the freshness check, including for committed data.
function timingFreshnessProblems(timings, suiteFiles, removed, root = REPO_ROOT) {
  return [
    ...unfoundTimed(timings, suiteFiles, removed).map(file => `${file}: no blocking suite finds this timed test and no removal entry accounts for it`),
    ...removedTestProblems(removed, timings, suiteFiles, root),
  ];
}

describe('shard-assign — persisted unit timing freshness', () => {
  it('committed unit timing keys match tests discovered in a blocking suite', async () => {
    // A test may move to integration before the bot refresh drops its old unit timing.
    // Require actual suite discovery: deleted files and files excluded from both still fail,
    // unless the pull request that deleted the test says so in a valid line of removed-tests.json.
    const files = new Set([
      ...await listUnitTestFiles(),
      ...await listTestFiles(REPO_ROOT, 'vitest.integration.config.ts'),
    ]);
    const removed = removedTests();
    expect(timingFreshnessProblems(loadTimings().unit, files, removed), 'If this pull request deletes or renames a timed test, '
      + 'add to scripts/ci/removed-tests.json: "<old path>": {"reason": "<one line>", '
      + '"replacedBy": "<test that now covers it>"}, with null instead if the tested code is gone.').toEqual([]);
  }, 30_000);

  it.each([
    ['moved out of the suites', 'off/timed.test.mjs'],
    ['its test ending dropped', 'tests/timed.mjs'],
    ['given the browser ending', 'tests/timed.spec.mjs'],
    ['its test ending dropped inside __tests__', '__tests__/timed.mjs'],
    ['given an arbitrary name outside the suites', 'off/archive.txt'],
  ])('stays red for a timed test %s', async (_, renamed) => {
    const root = mkdtempSync(join(tmpdir(), 'shard-renamed-'));
    try {
      for (const dir of ['tests', 'off', '__tests__']) mkdirSync(join(root, dir));
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      writeFileSync(join(root, 'vitest.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"] } };\n');
      writeFileSync(join(root, renamed), '');
      writeFileSync(join(root, 'tests/other.test.mjs'), '');
      const files = new Set(await listUnitTestFiles(root));
      const timings = { 'tests/timed.test.mjs': 3, 'tests/other.test.mjs': 1 };
      expect(timingFreshnessProblems(timings, files, {}, root)).toEqual([
        'tests/timed.test.mjs: no blocking suite finds this timed test and no removal entry accounts for it',
      ]);
      const removed = { 'tests/timed.test.mjs': { reason: 'renamed', replacedBy: renamed } };
      expect(timingFreshnessProblems(timings, files, removed, root))
        .toEqual([`tests/timed.test.mjs: no blocking suite finds its replacement ${renamed}`]);
      // A null entry permits real deletions, so the merge gate must independently
      // hold the rename even when freshness accepts the author's removal reason.
      removed['tests/timed.test.mjs'].replacedBy = null;
      expect(timingFreshnessProblems(timings, files, removed, root)).toEqual([]);
      const diffText = `diff --git a/tests/timed.test.mjs b/${renamed}\n`
        + `similarity index 100%\nrename from tests/timed.test.mjs\nrename to ${renamed}\n`
        + 'diff --git a/scripts/ci/removed-tests.json b/scripts/ci/removed-tests.json\n'
        + `@@ -1 +1 @@\n-{}\n+${JSON.stringify(removed)}\n`;
      expect(scanTestTampering({ diffText }).findings).toContainEqual(expect.objectContaining({
        path: 'tests/timed.test.mjs', kind: 'test-file-removed',
      }));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('passes a deleted timed test with a discovered replacement, and fails it without a line', () => {
    const timings = { 'tests/gone.test.mjs': 3 };
    const line = { 'tests/gone.test.mjs': { reason: 'merged coverage', replacedBy: 'tests/new.test.mjs' } };
    const files = new Set(['tests/new.test.mjs']);
    expect(timingFreshnessProblems(timings, files, {})).toEqual([
      'tests/gone.test.mjs: no blocking suite finds this timed test and no removal entry accounts for it',
    ]);
    expect(timingFreshnessProblems(timings, files, line)).toEqual([]);
  });

  it.each([
    ['tests/space name.test.mjs', 'off/space name.test.mjs'],
    ['tests/quote"name.test.mjs', 'off/quote"name.spec.mjs'],
    ['tests/line\nname.test.mjs', 'off/line\nname.test.mjs'],
    ['tests/café.test.mjs', 'off/café.test.mjs'],
    ['tests/Case.test.mjs', 'tests/case.test.mjs'],
    ['__tests__/helper.mjs', 'off/helper.mjs'],
  ])('holds a rename from %s with quoted paths and no hunks', (oldPath, path) => {
    const diffText = `diff --git ${JSON.stringify(`a/${oldPath}`)} ${JSON.stringify(`b/${path}`)}\n`
      + `similarity index 100%\nrename from ${JSON.stringify(oldPath)}\nrename to ${JSON.stringify(path)}\n`;
    expect(scanTestTampering({ diffText })).toMatchObject({
      tampered: true, evidenceIncomplete: false,
      findings: [expect.objectContaining({ path: oldPath, kind: 'test-file-removed' })],
    });
  });

  it('still scans surviving test content when a rename also changes cases', () => {
    const diffText = 'diff --git a/tests/old.test.mjs b/off/new.test.mjs\n'
      + 'similarity index 80%\nrename from tests/old.test.mjs\nrename to off/new.test.mjs\n'
      + "@@ -1 +1 @@\n-it('runs', () => {});\n+it.skip('runs', () => {});\n";
    expect(scanTestTampering({ diffText }).findings.map(finding => finding.kind))
      .toEqual(expect.arrayContaining(['test-file-removed', 'test-skipped', 'tests-removed']));
  });

  // The bot retires a timing only after the deletion is on main, so null must pass while the test is still timed.
  it('passes a deleted timed test whose line says the tested code is gone', () => {
    const line = { 'tests/gone.test.mjs': { reason: 'the code it tested is gone', replacedBy: null } };
    expect(timingFreshnessProblems({ 'tests/gone.test.mjs': 3 }, new Set(), line)).toEqual([]);
    // The line stays harmless after the bot has dropped the timing.
    expect(timingFreshnessProblems({}, new Set(), line)).toEqual([]);
  });

  it('asks a blocking suite for a named replacement, only while the removed test is still timed', () => {
    const line = { 'tests/gone.test.mjs': { reason: 'merged', replacedBy: 'tests/new.test.mjs' } };
    const timed = { 'tests/gone.test.mjs': 3 };
    expect(timingFreshnessProblems(timed, new Set(['tests/new.test.mjs']), line)).toEqual([]);
    expect(timingFreshnessProblems(timed, new Set(), line)).toEqual(['tests/gone.test.mjs: no blocking suite finds its replacement tests/new.test.mjs']);
    expect(timingFreshnessProblems({}, new Set(), line)).toEqual([]);
  });

  it('does not take an unreadable folder for an absent file', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-loop-'));
    try {
      symlinkSync('loop', join(root, 'loop'));
      expect(() => existsInAnyCase(root, 'loop/a.test.mjs')).toThrow(/ELOOP/);
      expect(existsInAnyCase(root, 'absent/a.test.mjs')).toBe(false);
      expect(() => timingFreshnessProblems({}, new Set(), {
        'loop/a.test.mjs': { reason: 'gone', replacedBy: null },
      }, root)).toThrow(/ELOOP/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a line for a file that is there, without a reason, or outside the repository', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-removed-'));
    try {
      mkdirSync(join(root, 'tests'));
      writeFileSync(join(root, 'tests/here.test.mjs'), '');
      const problems = (file, line) => timingFreshnessProblems({}, new Set(), { [file]: line }, root);
      const gone = { reason: 'gone', replacedBy: null };
      for (const file of ['tests/here.test.mjs', 'Tests/Here.test.mjs']) {
        expect(problems(file, gone)).toEqual([`${file}: the file is still there; remove its line`]);
      }
      for (const line of [null, 'gone', { reason: '  ', replacedBy: null }, { replacedBy: null }, { reason: 'gone' }, { reason: 'gone', replacedBy: 1 }]) {
        expect(problems('tests/gone.test.mjs', line)).toEqual([expect.stringMatching(/^tests\/gone\.test\.mjs: the line needs "reason" and "replacedBy"/)]);
      }
      for (const file of ['../out.test.mjs', '/abs.test.mjs', 'tests/../../out.test.mjs']) {
        expect(problems(file, gone)).toEqual([`${file}: not a path inside the repository`]);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('discovers migrated integration tests but rejects deleted or unassigned timing keys', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-migration-'));
    try {
      mkdirSync(join(root, 'tests'));
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      for (const file of ['unit', 'moved', 'unassigned']) {
        writeFileSync(join(root, 'tests', `${file}.test.mjs`), 'throw new Error("discovery must not execute tests");\n');
      }
      writeFileSync(join(root, 'vitest.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"], exclude: ["tests/moved.test.mjs", "tests/unassigned.test.mjs"] } };\n');
      writeFileSync(join(root, 'vitest.integration.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"], exclude: ["tests/unit.test.mjs", "tests/unassigned.test.mjs"] } };\n');
      const unit = await listUnitTestFiles(root);
      const integration = await listTestFiles(root, 'vitest.integration.config.ts');
      expect(unit).toEqual(['tests/unit.test.mjs']);
      expect(integration).toEqual(['tests/moved.test.mjs']);
      const files = new Set([...unit, ...integration]);
      const timings = { 'tests/unit.test.mjs': 1, 'tests/moved.test.mjs': 2, 'tests/deleted.test.mjs': 3, 'tests/unassigned.test.mjs': 4 };
      expect(Object.keys(timings).filter(file => !files.has(file))).toEqual(['tests/deleted.test.mjs', 'tests/unassigned.test.mjs']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('discovery preserves include/exclude rules without executing tests, setupFiles or globalSetup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-discovery-'));
    try {
      const sentinels = join(root, 'sentinels');
      mkdirSync(sentinels);
      const touch = (name) => `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(sentinels, name))}, '');\n`;
      for (const dir of ['tests/deep', 'tests/skip', 'other']) mkdirSync(join(root, dir), { recursive: true });
      for (const [file, name] of [['tests/a.test.mjs', 'a'], ['tests/deep/b.test.mjs', 'b'], ['tests/skip/c.test.mjs', 'c'], ['other/d.test.mjs', 'd'], ['tests/helper.mjs', 'helper']]) {
        writeFileSync(join(root, file), touch(name));
      }
      writeFileSync(join(root, 'setup.mjs'), touch('setup'));
      writeFileSync(join(root, 'global.mjs'), `${touch('global')}export default () => {};\n`);
      writeFileSync(join(root, 'vitest.config.ts'), `export default { test: ${JSON.stringify({
        include: ['tests/**/*.test.mjs'], exclude: ['tests/skip/**'], setupFiles: ['./setup.mjs'], globalSetup: ['./global.mjs'],
      })} };\n`);
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      expect(await listUnitTestFiles(root)).toEqual(['tests/a.test.mjs', 'tests/deep/b.test.mjs']);
      expect(readdirSync(sentinels)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});


describe('integration timing persistence', () => {
  it.each(['unit', 'soak', 'integration'])('updating %s round-trips all three sections', (suite) => {
    const dir = mkdtempSync(join(tmpdir(), 'timing-roundtrip-'));
    try {
      const file = join(dir, 'timings.json');
      const original = { unit: { 'u.test.mjs': 1 }, soak: { 's.test.mjs': 2 }, integration: { 'i.test.mjs': 3 } };
      writeFileSync(file, formatUpdatedTimings(original, suite, { 'new.test.mjs': 4 }));
      expect(loadTimings(file)).toEqual({ ...original, [suite]: { 'new.test.mjs': 4 } });
      expect(loadTimings(join(dir, 'missing'))).toEqual({ unit: {}, soak: {}, integration: {} });
      writeFileSync(file, JSON.stringify({ unit: original.unit, soak: original.soak }));
      expect(loadTimings(file).integration).toEqual({}); // persisted pre-TT1 format
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('CLI --update --suite=integration writes timings and refuses assignment or an empty update', () => {
    const dir = mkdtempSync(join(tmpdir(), 'integration-update-'));
    try {
      const script = join(dir, 'shard-assign.mjs');
      const file = join(dir, 'test-timings.json');
      const report = join(dir, 'report.json');
      writeFileSync(script, readFileSync(new URL('../shard-assign.mjs', import.meta.url)));
      const original = { unit: { 'u.test.mjs': 1 }, soak: { 's.test.mjs': 2 }, integration: {} };
      writeFileSync(file, JSON.stringify(original));
      // The copied CLI resolves its root two directories above its location.
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(dir, 'i.test.mjs'), startTime: 0, endTime: 2500 }] }));
      for (const env of [
        { GITHUB_ACTIONS: 'false', GITHUB_WORKFLOW: 'Refresh CI test timings' },
        { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'CI' },
        { GITHUB_ACTIONS: '', GITHUB_WORKFLOW: '' },
      ]) {
        const denied = spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], {
          env: { ...process.env, ...env }, encoding: 'utf8', timeout: 5000,
        });
        expect(denied.status).toBe(2);
        expect(denied.stderr).toMatch(/bot owns.*test-timings.json.*ci-timings-refresh/);
        expect(loadTimings(file)).toEqual(original);
      }
      execFileSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { timeout: 5000 });
      const updated = loadTimings(file);
      expect(updated.unit).toEqual(original.unit);
      expect(updated.soak).toEqual(original.soak);
      expect(Object.values(updated.integration)).toEqual([2.5]);
      for (const args of [[], ['--shard=1/2'], [`--update=${report}`, '--shard=1/2'], ['--update='], [`--update=${report}`, '--group=covered']]) {
        const result = spawnSync(process.execPath, [script, '--suite=integration', ...args], { encoding: 'utf8', timeout: 5000 });
        expect(result.status).toBe(2);
        expect(result.stderr).toMatch(/requires|forbids/);
      }
      expect(loadTimings(file)).toEqual(updated);
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(dir, 'i.test.mjs'), startTime: 5, endTime: 1 }] }));
      expect(spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { encoding: 'utf8', timeout: 5000 }).status).toBe(2);
      writeFileSync(report, '{}');
      const empty = spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { encoding: 'utf8', timeout: 5000 });
      expect(empty.status).toBe(2);
      expect(empty.stderr).toMatch(/refusing to overwrite/);
      expect(loadTimings(file)).toEqual(updated);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('shard balance metrics', () => {
  it('computes max/mean with median fallback for missing timings', () => {
    expect(balanceRatio([['a', 'missing'], ['b']], { a: 6, b: 2 })).toBeCloseTo(10 / 6);
    expect(() => balanceRatio([[], []], {})).toThrow(/positive shard loads/);
  });

  it('balances skewed synthetic timings within 1.2 using LPT', () => {
    const timings = { a: 100, b: 50, c: 40, d: 30, e: 20, f: 10, g: 10, h: 10 };
    expect(predictedBalance(Object.keys(timings), timings, 3)).toBeLessThanOrEqual(1.2);
  });

  it('detects drift in the old assignment while a fresh assignment stays balanced', () => {
    const old = { a: 1, b: 1, c: 1, d: 1 };
    const fresh = { a: 10, b: 1, c: 10, d: 1 };
    expect(staleRatio(Object.keys(old), old, fresh, 2)).toBeCloseTo(20 / 11);
    expect(predictedBalance(Object.keys(old), fresh, 2)).toBe(1);
  });

  it('refuses a balance check whose assignment leaves a shard empty', () => {
    const timings = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`t${i}`, 1]));
    expect(() => predictedBalance(Object.keys(timings), timings, 9)).toThrow(/empty/);
  });

  it('refuses a balance check with negative timings', () => {
    expect(() => predictedBalance(['a', 'b'], { a: 1, b: -1 }, 2)).toThrow(/negative/);
  });

  it('refuses a balance check without measurements', () => {
    expect(() => predictedBalance(['a', 'b'], {}, 2)).toThrow(/measured timings/);
  });

  it('refuses a balance check when any file is unmeasured, and passes a fully measured skewed set under 1.2', () => {
    expect(() => predictedBalance(['a', 'b', 'c'], { a: 1, b: 1 }, 2)).toThrow(/measured timings/);
    const timings = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`t${i}`, i % 7 === 0 ? 90 : 1 + (i % 5)]));
    expect(predictedBalance(Object.keys(timings), timings, 9)).toBeLessThanOrEqual(1.2);
  });
});
