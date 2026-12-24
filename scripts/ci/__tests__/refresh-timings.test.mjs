// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import { downloadReports, downloadRuns, medianTimings, expectedUnitShards, foldReports, main, refreshFromDir } from '../refresh-timings.mjs';
import { REPO_ROOT, timingsFromReports } from '../shard-assign.mjs';

// Public contracts for Phase 2:
// foldReports(dir) -> parsed report array, recursively matching timing-unit-*.json only.
// refreshFromDir({ dir, timingsFile, repoRoot }) -> { ok: boolean, reason: string }.
// Refusals return ok:false with an operator-readable reason; the CLI maps them to exit 2.
let root, repoRoot, dir, timingsFile;
const original = `${JSON.stringify({ _doc: 'old timings', unit: { 'removed.test.mjs': 99 }, soak: { 'baseline.test.mjs': 12 } }, null, 1)}\n`;
const files = Array.from({ length: 10 }, (_, i) => `tests/file-${i}.test.mjs`);
function report(file, ms = 1234) {
  return { testResults: [{ name: join(repoRoot, file), startTime: 100, endTime: 100 + ms }] };
}
function writeReport(index, body) {
  const file = join(dir, `artifact-${index}`, 'nested', `timing-unit-${index}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(body));
  return file;
}
// Shard reports are numbered 1..count, matching the fixture ci.yml matrix.
function seed(count = 10, coverage = 10) {
  return Array.from({ length: count }, (_, i) => writeReport(i + 1, report(files[i % coverage], 1234 + i * 100)));
}
// Extra test results ride in an existing shard's report, never as a stray report file.
function withResults(file, ...extra) {
  return { testResults: [report(file).testResults[0], ...extra] };
}
function cli(args = [`--dir=${dir}`]) {
  // Copy the future implementation into a throwaway repo: CLI defaults must never write real timings.
  const scripts = join(repoRoot, 'scripts', 'ci');
  mkdirSync(scripts, { recursive: true });
  for (const name of ['refresh-timings.mjs', 'shard-assign.mjs']) {
    copyFileSync(new URL(`../${name}`, import.meta.url), join(scripts, name));
  }
  return spawnSync(process.execPath, [join(scripts, 'refresh-timings.mjs'), ...args], {
    cwd: repoRoot, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
  });
}
// The minimum report count is one per CI unit shard, read from the checkout's ci.yml.
function writeCi(shards) {
  const ci = join(repoRoot, '.github', 'workflows', 'ci.yml');
  mkdirSync(dirname(ci), { recursive: true });
  writeFileSync(ci, yaml.safeDump({ jobs: { 'test-shard': { strategy: { matrix: { shard: shards } } } } }));
}
const tenShards = Array.from({ length: 10 }, (_, i) => i + 1);
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'true');
  vi.stubEnv('GITHUB_WORKFLOW', 'Refresh CI test timings');
  root = mkdtempSync(join(tmpdir(), 'refresh-timings-'));
  repoRoot = join(root, 'repo');
  dir = join(root, 'reports');
  timingsFile = join(repoRoot, 'scripts', 'ci', 'test-timings.json');
  mkdirSync(dirname(timingsFile), { recursive: true });
  mkdirSync(dir);
  mkdirSync(join(repoRoot, 'tests'));
  for (const file of files) writeFileSync(join(repoRoot, file), '');
  writeFileSync(join(repoRoot, 'vitest.config.ts'), "export default { test: { include: ['tests/**/*.test.mjs'] } };\n");
  symlinkSync(join(REPO_ROOT, 'node_modules'), join(repoRoot, 'node_modules'), 'dir');
  writeFileSync(timingsFile, original);
  writeCi(tenShards);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

describe('refresh-timings recursive report fold', () => {
  it('finds nested unit reports, ignores soak and unrelated JSON, and uses the existing timing fold', async () => {
    const a = report(files[0], 1234);
    const b = report(files[0], 2501);
    const c = report(files[1], 500);
    writeReport(1, a); writeReport(2, b); writeReport(3, c);
    writeFileSync(join(dir, 'timing-soak-1.json'), 'invalid ignored JSON');
    writeFileSync(join(dir, 'unrelated.json'), '{}');
    const reports = await foldReports(dir);
    expect(reports).toHaveLength(3);
    expect(reports).toEqual(expect.arrayContaining([a, b, c]));
    expect(timingsFromReports(reports, repoRoot)).toEqual({ [files[0]]: 2.5, [files[1]]: 0.5 });
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('returns no reports for an empty directory', async () => {
    expect(await foldReports(dir)).toEqual([]);
  });
});

describe('refresh-timings safety rails', () => {
  it.each([
    ['false', 'Refresh CI test timings'],
    ['true', 'CI'],
    ['', ''],
  ])('refuses non-owner environment %s/%s before writing or downloading', async (actions, workflow) => {
    vi.stubEnv('GITHUB_ACTIONS', actions);
    vi.stubEnv('GITHUB_WORKFLOW', workflow);
    seed();
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/bot owns.*test-timings.json.*ci-timings-refresh/);
    const exec = vi.fn();
    await expect(main(['--runs=1'], { exec })).rejects.toThrow(/bot owns/);
    expect(exec).not.toHaveBeenCalled();
    expect(cli().status).toBe(2);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('refuses an outside-checkout report even with complete inventory coverage, preserving existing bytes', async () => {
    seed();
    writeReport(10, withResults(files[9], { name: join(root, 'outside.test.mjs'), startTime: 0, endTime: 1000 }));
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/repository-relative/);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('refuses fewer than ten reports despite complete file coverage and leaves bytes untouched', async () => {
    seed(9);
    writeReport(1, { testResults: files.map((file) => report(file).testResults[0]) });
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/missing timing-unit-10\.json/);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('refuses ten reports covering only 80% of current tests, without writing', async () => {
    seed(10, 8);
    // Obsolete entries cannot inflate the coverage numerator.
    writeReport(10, withResults(files[1], ...Array.from({ length: 30 }, (_, i) => report(`removed-${i}.test.mjs`).testResults[0])));
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/coverage|90|stale/i);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('fails closed on an unreadable report directory and preserves existing timings', async () => {
    const result = await refreshFromDir({ dir: join(root, 'missing'), timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toEqual(expect.any(String));
    expect(result.reason.length).toBeGreaterThan(0);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('fails closed on malformed matching JSON rather than silently skipping it', async () => {
    seed();
    writeFileSync(join(dir, 'timing-unit-broken.json'), '{broken');
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/report|json|parse|invalid/i);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('accepts exactly ten reports and exactly 90% coverage', async () => {
    seed(10, 9);
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result).toMatchObject({ ok: true, reason: expect.any(String) });
    expect(Object.keys(JSON.parse(readFileSync(timingsFile, 'utf8')).unit)).toHaveLength(9);
  });

  it.each(['too few reports', 'low coverage'])('CLI exits 2 for %s and preserves the file', (why) => {
    seed(why === 'too few reports' ? 9 : 10, why === 'low coverage' ? 8 : 10);
    const result = cli();
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(`${result.stdout}${result.stderr}`).toMatch(/report|coverage|90|10/i);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  }, 20_000);
});

describe('refresh-timings writer compatibility', () => {
  it('writes byte-identical sorted output to shard-assign --update and preserves soak timings', async () => {
    const paths = seed();
    const scripts = dirname(timingsFile);
    const assign = join(scripts, 'shard-assign.mjs');
    copyFileSync(new URL('../shard-assign.mjs', import.meta.url), assign);
    const update = spawnSync(process.execPath, [assign, '--suite=unit', `--update=${paths.join(',')}`], {
      cwd: repoRoot, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024,
    });
    expect(update.error).toBeUndefined();
    expect(update.status).toBe(0);
    const expected = readFileSync(timingsFile, 'utf8');
    writeFileSync(timingsFile, original);
    expect((await refreshFromDir({ dir, timingsFile, repoRoot })).ok).toBe(true);
    const actual = readFileSync(timingsFile, 'utf8');
    expect(actual).toBe(expected);
    expect(JSON.parse(actual).soak).toEqual({ 'baseline.test.mjs': 12 });
    const unit = JSON.parse(actual).unit;
    expect(Object.keys(unit)).toEqual([...Object.keys(unit)].sort());
    expect(unit).not.toHaveProperty('removed.test.mjs');
  });

  it('drops a dead stored entry on refresh, and that entry does not change the stale ratio', async () => {
    seed();
    // files[9] has no stored timing, so it gets the median: dead entries must not move that.
    const live = Object.fromEntries(files.slice(0, 9).map((file, i) => [file, i + 1]));
    const dead = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`tests/gone-${i}.test.mjs`, 100]));
    const run = async (unit) => {
      writeFileSync(timingsFile, JSON.stringify({ unit, soak: {} }));
      const result = await refreshFromDir({ dir, timingsFile, repoRoot, total: 3 });
      expect(Object.keys(JSON.parse(readFileSync(timingsFile, 'utf8')).unit)).toEqual([...files].sort());
      return result.reason;
    };
    expect(await run({ ...live, ...dead })).toBe(await run(live));
  });

  it('writes only currently discovered test files, dropping obsolete report entries', async () => {
    seed();
    // A CI run built before a test file was renamed or deleted still reports the old name.
    writeReport(10, withResults(files[9], report('tests/renamed-away.test.mjs').testResults[0]));
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(true);
    expect(Object.keys(JSON.parse(readFileSync(timingsFile, 'utf8')).unit)).toEqual([...files].sort());
  });
});

describe('refresh-timings report threshold follows the CI unit shard matrix', () => {
  it('needs one report per ci.yml unit shard, not a fixed ten', async () => {
    writeCi([1, 2, 3, 4, 5]);
    expect(expectedUnitShards(repoRoot)).toEqual([1, 2, 3, 4, 5]);
    seed(4);
    writeReport(1, { testResults: files.map((file) => report(file).testResults[0]) });
    expect((await refreshFromDir({ dir, timingsFile, repoRoot })).reason).toMatch(/Found 4 unit reports; need exactly one per CI unit shard \(5\): missing timing-unit-5\.json/);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
    seed(5);
    writeReport(1, { testResults: files.map((file) => report(file).testResults[0]) });
    expect((await refreshFromDir({ dir, timingsFile, repoRoot })).ok).toBe(true);
  });

  it('a duplicate shard report cannot pad the count to stand in for a missing shard', async () => {
    seed(9);
    writeReport(1, { testResults: files.map((file) => report(file).testResults[0]) });
    const copy = join(dir, 'second-download', 'timing-unit-1.json');
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(dir, 'artifact-1', 'nested', 'timing-unit-1.json'), copy);
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/Found 10 unit reports.*missing timing-unit-10\.json; duplicate timing-unit-1\.json/);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('refuses a report from a shard the matrix does not have, even with every shard present', async () => {
    seed();
    writeReport(11, report(files[0]));
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/unexpected timing-unit-11\.json/);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('matches the real ci.yml unit shards', () => {
    const ci = yaml.safeLoad(readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'));
    expect(expectedUnitShards()).toEqual(ci.jobs['test-shard'].strategy.matrix.shard);
  });

  it.each([
    ['a missing ci.yml', () => rmSync(join(repoRoot, '.github'), { recursive: true })],
    ['an empty shard matrix', () => writeCi([])],
    ['a non-list shard matrix', () => writeCi('${{ fromJSON(vars.SHARDS) }}')],
    ['duplicate shard ids', () => writeCi([1, 1, 2])],
  ])('refuses on %s and preserves the file', async (_, mutate) => {
    seed();
    mutate();
    expect(() => expectedUnitShards(repoRoot)).toThrow(/shard/i);
    const result = await refreshFromDir({ dir, timingsFile, repoRoot });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/shard/i);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });
});

describe('refresh-timings atomic replacement', () => {
  const leftovers = () => readdirSync(dirname(timingsFile)).filter(name => name.endsWith('.pending'));

  it('a staged write that fails part-way leaves the destination bytes intact and no staging file', async () => {
    seed();
    const io = {
      writeFile: async (path, data, options) => { await writeFile(path, data.slice(0, 10), options); throw new Error('disk full'); },
    };
    const result = await refreshFromDir({ dir, timingsFile, repoRoot, io });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/disk full/) });
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
    expect(leftovers()).toEqual([]);
  });

  it('a failed rename leaves the destination bytes intact and no staging file', async () => {
    seed();
    const io = { rename: async () => { throw new Error('rename refused'); } };
    const result = await refreshFromDir({ dir, timingsFile, repoRoot, io });
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/rename refused/) });
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
    expect(leftovers()).toEqual([]);
  });
});

describe('refresh-timings CI artifact download trust boundary', () => {
  const recorder = (runList = '[{"databaseId":4242}]') => {
    const calls = [];
    const exec = (cmd, args, options) => {
      calls.push({ cmd, args, options });
      if (args[1] === 'list') return runList;
      if (args[0] === 'api') return JSON.stringify({ total_count: 1, artifacts: [{ name: 'timing-unit-1', expired: false }] });
      return '';
    };
    return { calls, exec };
  };

  it('latest selects the newest successful ci.yml push on main with timing artifacts, then downloads by argv', async () => {
    const { calls, exec } = recorder();
    await downloadReports('latest', '/scratch/reports', { exec });
    expect(calls.map(({ cmd, args }) => [cmd, args])).toEqual([
      ['gh', ['run', 'list', '--workflow=ci.yml', '--branch=main', '--status=success', '--event=push', '--limit=50', '--json=databaseId']],
      ['gh', ['api', 'repos/{owner}/{repo}/actions/runs/4242/artifacts?per_page=100']],
      ['gh', ['run', 'download', '4242', '--pattern=timing-unit-*', '--dir', '/scratch/reports']],
    ]);
    for (const { options } of calls) expect(options).toMatchObject({ cwd: REPO_ROOT, timeout: 120_000, maxBuffer: 1024 * 1024 });
  });

  it('an explicit numeric run downloads without a run lookup', async () => {
    const { calls, exec } = recorder();
    await downloadReports('77', '/scratch/reports', { exec });
    expect(calls.map(({ args }) => args)).toEqual([['run', 'download', '77', '--pattern=timing-unit-*', '--dir', '/scratch/reports']]);
  });

  it.each([
    ['no successful run', '[]'],
    ['a non-numeric run id', '[{"databaseId":"1;touch x"}]'],
    ['a missing run id', '[{}]'],
    ['a run id with a trailing newline', '[{"databaseId":"4242\\n"}]'],
  ])('refuses before any download when latest finds %s', async (_, runList) => {
    const { calls, exec } = recorder(runList);
    await expect(downloadReports('latest', '/scratch/reports', { exec })).rejects.toThrow(/No valid CI run window|No timing artifacts/);
    expect(calls.map(({ args }) => args[1])).toEqual(['list']);
  });

  it.each(['1;x', '$(id)', '1 2', '-1', '', '77\n', '77\r', '77\u2028', '77\u2029'])('refuses explicit run id %j before any gh call', async (run) => {
    const { calls, exec } = recorder();
    await expect(downloadReports(run, '/scratch/reports', { exec })).rejects.toThrow(/No valid CI run ID/);
    expect(calls).toEqual([]);
  });

  it.each([
    [[]],
    [['--run=1;x']],
    [['--run=']],
    [['--run=12a']],
    [['--run=77\n']],
    [['--run=latest\r']],
    [['--run=77\u2028']],
    [['--run=77\u2029']],
    [['--dir=reports\n']],
    [['--dir=']],
    [['--run=latest', '--dir=x']],
    [['--update=x']],
  ])('main rejects argv %j with usage', async (argv) => {
    await expect(main(argv)).rejects.toThrow(/^usage: refresh-timings\.mjs/);
  });

  it('strips terminal control characters from refusal messages written to workflow logs', () => {
    seed();
    writeFileSync(join(dir, 'timing-unit-\u001b]8;;evil\u0007.json'), '{}');
    const result = cli();
    expect(result.status).toBe(2);
    const line = result.stderr.split('\n').find(text => text.includes('Invalid unit report'));
    expect(line).toContain('evil');
    expect(line).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
  }, 20_000);
});

describe('rolling timing refresh', () => {
  it('refreshes through reused artifact-less main runs and downloads only runs with timing artifacts', async () => {
    const calls = [];
    const download = rollingExec([1000, 3000], calls);
    const exec = (cmd, args, options) => {
      if (args[1] === 'list') {
        const limit = Number(args.find(a => a.startsWith('--limit=')).slice(8));
        return JSON.stringify([99, 100, 98, 101].slice(0, limit).map(databaseId => ({ databaseId })));
      }
      if (args[0] === 'api') {
        const hasTimings = /runs\/(100|101)\//.test(args[1]);
        const artifacts = hasTimings ? [{ name: 'timing-unit-1', expired: false }] : [];
        return JSON.stringify({ total_count: artifacts.length, artifacts });
      }
      if (['99', '98'].includes(args[2])) throw new Error('no artifacts match timing-unit-*');
      return download(cmd, args, options);
    };
    expect(await main(['--runs=2'], { exec, timingsFile, repoRoot })).toBe(0);
    expect(calls.map(c => c.args[2])).toEqual(['100', '101']);
    expect(JSON.parse(readFileSync(timingsFile, 'utf8')).unit).toEqual(Object.fromEntries(files.map(file => [file, 2])));
  });

  it('takes odd and even medians across only runs containing each file', () => {
    expect(medianTimings([{ a: 1, b: 2 }, { a: 100, b: 4 }, { a: 3, c: 9 }])).toEqual({ a: 3, b: 3, c: 9 });
    expect(medianTimings([])).toEqual({});
  });

  function rollingExec(samples, calls) {
    return (cmd, args, options) => {
      calls.push({ cmd, args, options });
      if (args[1] === 'list') return JSON.stringify(samples.map((_, i) => ({ databaseId: 100 + i })));
      if (args[0] === 'api') return JSON.stringify({ total_count: 1, artifacts: [{ name: 'timing-unit-1', expired: false }] });
      const index = Number(args[2]) - 100;
      const target = args.at(-1);
      const sample = samples[index];
      for (let i = 0; i < (sample === null ? 9 : 10); i++) {
        writeFileSync(join(target, `timing-unit-${i + 1}.json`), JSON.stringify(report(files[i], sample ?? 1000)));
      }
      return '';
    };
  }

  it('downloads a bounded successful main push window in separate directories, refuses when any run is incomplete and writes medians of complete runs', async () => {
    const calls = [];
    expect(await main(['--runs=5'], { exec: rollingExec([1000, 3000, null, 2000, 99000], calls), timingsFile, repoRoot })).toBe(2);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
    calls.length = 0;
    expect(await main(['--runs=5'], { exec: rollingExec([1000, 3000, 2000, 4000, 99000], calls), timingsFile, repoRoot })).toBe(0);
    expect(calls[0].args).toEqual(['run', 'list', '--workflow=ci.yml', '--branch=main', '--status=success', '--event=push', '--limit=50', '--json=databaseId']);
    const downloads = calls.filter(c => c.args[1] === 'download');
    expect(downloads.map(c => c.args.slice(0, 4))).toEqual([100, 101, 102, 103, 104].map(id => ['run', 'download', String(id), '--pattern=timing-unit-*']));
    expect(new Set(downloads.map(c => c.args.at(-1))).size).toBe(5);
    expect(calls.every(c => c.cmd === 'gh' && c.options.timeout === 120000 && c.options.maxBuffer === 1024 * 1024 && !c.options.shell)).toBe(true);
    expect(JSON.parse(readFileSync(timingsFile, 'utf8')).unit).toEqual(Object.fromEntries(files.map(file => [file, 3])));
  });

  it('requires at least one complete run and preserves bytes when every run is incomplete', async () => {
    expect(await main(['--runs=2'], { exec: rollingExec([null, null], []), timingsFile, repoRoot })).toBe(2);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('does not write when the old assignment remains below min-stale, defaulting the window to five', async () => {
    const calls = [];
    const measured = `${JSON.stringify({ unit: Object.fromEntries(files.map(file => [file, 1])), soak: {} }, null, 1)}\n`;
    writeFileSync(timingsFile, measured);
    expect(await main(['--min-stale=1.9'], { exec: rollingExec([1000], calls), timingsFile, repoRoot })).toBe(0);
    expect(calls[0].args).toContain('--limit=50');
    expect(readFileSync(timingsFile, 'utf8')).toBe(measured);
  });

  it('refreshes despite min-stale when the stored map no longer measures the current files', async () => {
    writeFileSync(timingsFile, JSON.stringify({ unit: { 'deleted.test.mjs': 1 }, soak: {} }));
    expect(await main(['--runs=1', '--min-stale=100'], { exec: rollingExec([1000], []), timingsFile, repoRoot })).toBe(0);
    expect(Object.keys(JSON.parse(readFileSync(timingsFile, 'utf8')).unit)).not.toContain('deleted.test.mjs');
  });

  it('refreshes despite min-stale when the stored map holds a deleted test', async () => {
    writeFileSync(timingsFile, JSON.stringify({ unit: { ...Object.fromEntries(files.map(file => [file, 1])), 'deleted.test.mjs': 1 }, soak: {} }));
    expect(await main(['--runs=1', '--min-stale=100'], { exec: rollingExec([1000], []), timingsFile, repoRoot })).toBe(0);
    expect(Object.keys(JSON.parse(readFileSync(timingsFile, 'utf8')).unit)).not.toContain('deleted.test.mjs');
  });

  it('refreshes despite min-stale when the stored map holds a negative timing', async () => {
    writeFileSync(timingsFile, JSON.stringify({ unit: { ...Object.fromEntries(files.map(file => [file, 1])), [files[0]]: -1 }, soak: {} }));
    expect(await main(['--runs=1', '--min-stale=100'], { exec: rollingExec([1000], []), timingsFile, repoRoot })).toBe(0);
    expect(Object.values(JSON.parse(readFileSync(timingsFile, 'utf8')).unit).every(v => v >= 0)).toBe(true);
  });

  it('does not skip on min-stale when the fresh evidence omits a current file', async () => {
    const measured = `${JSON.stringify({ unit: Object.fromEntries(files.map(file => [file, 1])), soak: {} }, null, 1)}\n`;
    writeFileSync(timingsFile, measured);
    const exec = rollingExec([1000], []);
    const partial = (cmd, args, options) => { const out = exec(cmd, args, options); if (args[1] === 'download') writeFileSync(join(args.at(-1), 'timing-unit-10.json'), JSON.stringify({ testResults: [] })); return out; };
    expect(await main(['--runs=1', '--min-stale=100'], { exec: partial, timingsFile, repoRoot })).toBe(0);
    expect(readFileSync(timingsFile, 'utf8')).not.toBe(measured);
  });

  it('writes when drift meets the threshold', async () => {
    expect(await main(['--runs=1', '--min-stale=1'], { exec: rollingExec([1000], []), timingsFile, repoRoot })).toBe(0);
    expect(readFileSync(timingsFile, 'utf8')).not.toBe(original);
  });

  it.each([0, 6, 100, 1.5])('refuses window size %s before GitHub calls with an explicit-run fallback', async runs => {
    const calls = [];
    await expect(downloadRuns(runs, dir, { exec: (...args) => calls.push(args) })).rejects.toThrow(/1..5.*--run=<id>/);
    expect(calls).toEqual([]);
  });

  it.each(['[{}]', '[{"databaseId":"1;x"}]', '[{"databaseId":1},{"databaseId":1}]', JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ databaseId: i + 1 })))])('refuses invalid or oversized run evidence %s before downloads', async evidence => {
    const calls = [];
    await expect(downloadRuns(1, dir, { exec: (_, args) => { calls.push(args); return evidence; } })).rejects.toThrow(/valid CI run window/);
    expect(calls).toHaveLength(1);
  });

  it.each(['--run=latest', '--runs=2'])('%s skips reused, unrelated and expired-only runs', async source => {
    const calls = [];
    const download = rollingExec([1000], calls);
    const exec = (cmd, args, options) => {
      if (args[1] === 'list') return JSON.stringify([103, 102, 101, 100].map(databaseId => ({ databaseId })));
      if (args[0] === 'api') {
        const id = Number(args[1].match(/runs\/(\d+)\//)[1]);
        const artifacts = id === 103 ? [] : [{ name: id === 102 ? 'coverage-1' : 'timing-unit-1', expired: id === 101 }];
        return JSON.stringify({ total_count: artifacts.length, artifacts });
      }
      return download(cmd, args, options);
    };
    expect(await main([source], { exec, timingsFile, repoRoot })).toBe(0);
    expect(calls.map(c => c.args[2])).toEqual(['100']);
  });

  it.each([[[]], [Array.from({ length: 50 }, (_, i) => ({ databaseId: i + 1 }))]])('no artifact-bearing run within the bounded lookback preserves timings and names the explicit fallback', async candidates => {
    const calls = [];
    const exec = (_, args) => {
      calls.push(args);
      return JSON.stringify(args[1] === 'list' ? candidates : { total_count: 0, artifacts: [] });
    };
    await expect(main(['--runs=5'], { exec, timingsFile, repoRoot })).rejects.toThrow(/No timing artifacts.*50.*--run=<id>/);
    expect(calls.filter(a => a[0] === 'api')).toHaveLength(candidates.length);
    expect(calls.some(a => a[1] === 'download')).toBe(false);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it('refuses a truncated artifact listing even when it contains a valid timing artifact', async () => {
    const calls = [];
    const exec = (_, args) => {
      calls.push(args);
      if (args[1] === 'list') return '[{"databaseId":100}]';
      return JSON.stringify({ total_count: 2, artifacts: [{ name: 'timing-unit-1', expired: false }] });
    };
    await expect(main(['--runs=1'], { exec, timingsFile, repoRoot })).rejects.toThrow(/Incomplete artifact listing/);
    expect(calls.some(args => args[1] === 'download')).toBe(false);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it.each([{}, { total_count: 1, artifacts: [] }, { total_count: 101, artifacts: [] },
    { total_count: 1, artifacts: [{ name: 'timing-unit-1' }] }, 'invalid JSON', 'API failure', 'download failure',
  ])('refuses incomplete artifact evidence or IO failure without changing timings: %j', async evidence => {
    const exec = (_, args) => {
      if (args[1] === 'list') return '[{"databaseId":100}]';
      if (evidence === 'API failure') throw new Error('API failure');
      if (args[1] === 'download') throw new Error('download failure');
      if (evidence === 'invalid JSON') return '{';
      return JSON.stringify(evidence === 'download failure' ? { total_count: 1, artifacts: [{ name: 'timing-unit-1', expired: false }] } : evidence);
    };
    await expect(main(['--runs=1'], { exec, timingsFile, repoRoot })).rejects.toThrow();
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });

  it.each(['--runs=0', '--runs=6', '--runs=1.5', '--min-stale=NaN', '--min-stale=0.5'])('rejects invalid CLI bounds %s', async arg => {
    await expect(main([arg])).rejects.toThrow(/usage:/);
  });

  it('rolling refresh retains the 90% coverage requirement', async () => {
    const exec = rollingExec([1000], []);
    const incompleteCoverage = (cmd, args, options) => {
      const result = exec(cmd, args, options);
      if (args[1] === 'download') for (const index of [9, 10]) {
        writeFileSync(join(args.at(-1), `timing-unit-${index}.json`), JSON.stringify(report(files[0])));
      }
      return result;
    };
    expect(await main(['--runs=1'], { exec: incompleteCoverage, timingsFile, repoRoot })).toBe(2);
    expect(readFileSync(timingsFile, 'utf8')).toBe(original);
  });
});

describe('shard balance CLI', () => {
  it('prints predicted balance, exits 3 above the limit, and honors max-ratio', () => {
    const assign = join(dirname(timingsFile), 'shard-assign.mjs');
    copyFileSync(new URL('../shard-assign.mjs', import.meta.url), assign);
    writeFileSync(timingsFile, JSON.stringify({ unit: Object.fromEntries(files.map(f => [f, 1])) }));
    const run = (...args) => spawnSync(process.execPath, [assign, '--suite=unit', '--balance', '--total=9', ...args], {
      cwd: repoRoot, encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024,
    });
    const refused = run();
    expect(refused.status, refused.stderr).toBe(3);
    expect(refused.stdout).toBe('predicted slowest/average 1.80\n');
    expect(run('--max-ratio=2').status).toBe(0);
    expect(run('--max-ratio=NaN').status).toBe(2);
    const invalid = spawnSync(process.execPath, [assign, '--suite=unit', '--balance', '--total=0'], { encoding: 'utf8', timeout: 15000 });
    expect(invalid.status).toBe(2);
  }, 30000);
});
