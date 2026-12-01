/**
 * @file scripts/lib/__tests__/verify-lane-gate.test.mjs
 * @description Executable proof for #3372 + #3395: `verify-lane.mjs`'s default gate must invoke the diff-driven
 *   test selection (#2681) instead of an unconditional `npm run test:unit`, AND scope its check:standards half to
 *   `--local --files=<changed>` per #1937 whenever the changed set touches neither `backlog/` nor a gate-self/
 *   policy-core path (#3395) — AND the fail-safe direction must not regress for either half. Tests the pure
 *   decision core (`resolveDefaultGate`/`canScopeCheckStandards`) directly with an injected `runGit`, mirroring
 *   `scripts/readiness/__tests__/test-selection.test.mjs`'s own convention (no real git/npm/vitest IO — fast,
 *   hermetic, and immune to whatever the *current* diff of the repo happens to be). A source-wiring guard at the
 *   bottom pins that `verify-lane.mjs` actually calls this function for its default gate, so the decision core
 *   being correct can never silently drift from what ships.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { LANE_RELEASE_LITTER_ALLOWLIST } from '../lane-litter.mjs';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, existsSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { alwaysRunPlan, alwaysRunInventory, verifyStandardsPolicy, STANDARDS_AUTO_PREFIXES, standardsRelevantPath, decideStandardsHalf, verifyPhaseAdmissionEnabled, verifyFastTargets, phaseAdmissionKind, verifyRelatedMode, buildPhaseOutcome, firstStandardsErrorId, verifyTestTimeoutFactor, scaledTimeoutFlags, buildVerifyPhases, formatVerifyPhases, explicitGateRefusal, resolveDefaultGate as resolveGate, resolvePushDefaultGate, matchRequestedDefaultGate, canScopeCheckStandards, composeGate, describeGate, laneRelevantChangeSince, computeWorkingTreeHash, stableTreeHash, FULL_GATE, MAX_RELATED_TARGETS, CARD_ONLY_SKIP_GATE, localDiffIsCardOnly } from '../verify-lane-gate.mjs';
import { phaseAdmissionPlan, localPhaseReason } from '../verify-remote-routing.mjs';
import { localChangedSet } from '../verify-lane-gate.mjs';
import { selectionRequiredResult, selectionRefusalFromOutput } from '../verify-lane-gate.mjs';

import { ciOnlyDecision, hostSaturation } from '../verify-ci-only.mjs';
import { validateVerifySettings } from '../verify-settings.mjs';
import { relatedSelection } from '../verify-lane-gate.mjs';
import { scanCommands } from '../repo-scan-tests.mjs';

// Historical refusal cases model a saturated host; never sample this test runner's host.
const resolveDefaultGate = options => resolveGate({ saturation: () => ({ saturated: true }), ...options });

/** A synthetic git runner for the xpnhz4o working-tree changed set: `merge-base` resolves to a fixed sha;
 *  `diff --name-only <sha>` returns the (working-tree) changed files; `--diff-filter=D` the deleted ones;
 *  `ls-files --others` the untracked ones; `grep -l -F -e <needle>…` the test files naming a needle (exit 1 —
 *  a throw — when none do, exactly as real `git grep`). No real git process. */
function fakeGit(changedFiles, { deleted = [], untracked = [], grepHits = {}, origin = 'https://github.com/web-everything/web-everything.git' } = {}) {
  return (args) => {
    if (args[0] === 'remote') { if (origin === null) throw new Error('no origin'); return origin; }
    if (args[0] === 'merge-base') return 'deadbeef';
    if (args[0] === 'diff' && args.includes('--diff-filter=D')) return deleted.join('\n');
    if (args[0] === 'diff') {
      expect(args).toEqual(['diff', '--name-only', 'deadbeef']);
      return changedFiles.join('\n');
    }
    if (args[0] === 'ls-files') return untracked.join('\n');
    if (args[0] === 'grep') {
      const needles = args.filter((_, i) => args[i - 1] === '-e');
      const hits = Array.from(new Set(needles.flatMap((n) => grepHits[n] || [])));
      if (!hits.length) throw new Error('git grep: exit 1 (no match)');
      return hits.join('\n');
    }
    throw new Error(`unexpected git invocation in test: ${args.join(' ')}`);
  };
}

/** Factor 1 = vitest's own timeouts, i.e. the exact pre-WE_VERIFY_TEST_TIMEOUT_FACTOR command. */
const TODAY = Object.freeze({ WE_VERIFY_TEST_TIMEOUT_FACTOR: '1' });

describe('DEL-ORPHAN-1 post-change deletion lookup', () => {
  const FULL = 'npx vitest run && node scripts/check-standards.mjs';
  const guards = ['fx/__tests__/guard-a.test.mjs', 'fx/__tests__/guard-b.test.mjs'];
  const fixture = 'scripts/lib/__tests__/__fixtures__/gone.json';
  const T3 = scaledTimeoutFlags(3);
  const noMatch = () => { throw Object.assign(new Error('exit 1'), { status: 1, stdout: '' }); };
  const record = (file, line) => `${file}\0${1}\0${line}\n`;
  const exts = ['mjs', 'cjs', 'js', 'jsx', 'ts', 'tsx', 'mts', 'cts', 'json'];
  const grepPrefix = ['grep', '--no-color', '--no-column', '--untracked', '--no-textconv', '-z', '-n', '-F'];

  // Every reader and git operation targets this temporary tree or explicit synthetic evidence.
  // In particular, neither default settings nor the host's saturation/remote/cwd are consulted.
  function withTree({ deleted = ['fx/gone.mjs'], changed = deleted, files = {}, untracked = [],
    grep = noMatch, intercept, reader, missingReader = false, settings = {}, realGit = false } = {}, check) {
    const root = mkdtempSync(join(tmpdir(), 'del-orphan-'));
    const texts = { ...Object.fromEntries(guards.map(f => [f, '// guard'])), ...files };
    const fileConfig = validateVerifySettings({ selection: 'pr', relatedMode: 'import-only', testTimeoutFactor: 3,
      relatedMaxTests: 40, relatedDepth: 2, alwaysRunTests: guards, standards: 'always',
      skipLocalForCardOnly: false, shardMinTests: 0, ...settings });
    const calls = [];
    const gitEnv = { PATH: process.env.PATH, TMPDIR: root, HOME: root, XDG_CONFIG_HOME: root,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      GIT_AUTHOR_DATE: '2026-12-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-01T00:00:00Z' };
    const git = args => execFileSync('git', args, { cwd: root, env: gitEnv, encoding: 'utf8',
      timeout: 5000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    const put = (p, text) => {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), text);
    };
    try {
      for (const [p, text] of Object.entries(texts)) put(p, text);
      if (realGit) {
        git(['init', '-q']);
        for (const p of deleted) put(p, '{}');
        git(['add', '.']);
        git(['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture']);
        for (const p of deleted) unlinkSync(join(root, p));
      }
      for (const p of untracked) put(p, texts[p] ?? '// untracked');
      const readRepoFile = reader ? p => reader(p, root) : p => p === 'scripts/check-standards.mjs'
        ? 'export {};' : readFileSync(join(root, p), 'utf8');
      const runGit = args => {
        calls.push(args);
        if (intercept) { const result = intercept(args); if (result !== undefined) return result; }
        if (args[0] === 'remote') return 'https://github.com/web-everything/web-everything.git';
        if (realGit) return git(args[0] === 'merge-base' ? ['rev-parse', 'HEAD'] : args);
        if (args[0] === 'merge-base') return 'deadbeef';
        if (args[0] === 'diff') return (args.includes('--diff-filter=D') ? deleted : changed).join('\n');
        if (args[0] === 'ls-files') return (args.includes('--cached')
          ? [...new Set([...Object.keys(texts), ...untracked])] : untracked).join('\n');
        if (args[0] === 'grep') return grep(args);
        throw new Error(`unexpected fixture Git call: ${JSON.stringify(args)}`);
      };
      const options = { env: {}, runGit, readRepoFile: missingReader ? undefined : readRepoFile,
        fileExists: p => !deleted.includes(p), fileConfig, scripts: ['test:unit', 'check:standards'],
        saturation: () => ({ saturated: false, known: true }) };
      check({ gate: overrides => resolveDefaultGate({ ...options, ...overrides }), options, calls, root, git, put, readRepoFile });
    } finally { rmSync(root, { recursive: true, force: true }); }
  }

  function expectSelected(gate, changedFiles, tests) {
    const testCommand = `npx vitest run ${tests.map(p => `'${p}'`).join(' ')} --passWithNoTests${T3}`;
    const scans = scanCommands({ changedFiles, fileExists: () => true }).map(c => c + T3);
    expect(scans.length).toBeGreaterThan(0);
    const standardsCommand = `npm run check:standards -- --local --files='${[...changedFiles].sort().join(',')}'`;
    expect(gate.testCommand).toBe(testCommand);
    expect(gate.scanCommands).toEqual(scans);
    expect(gate.standardsCommand).toBe(standardsCommand);
    expect(gate.command).toBe([testCommand, ...scans, standardsCommand].join(' && '));
  }

  it('deletion-only orphan diff runs exactly guards, scan and standards', () => {
    withTree({}, ({ gate, calls }) => {
      const result = gate();
      expect(result.decision.selection).toMatchObject({ status: 'capped-fallback', tests: guards });
      expectSelected(result, ['fx/gone.mjs'], guards);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'ok', candidates: ['fx/gone.mjs'],
        exempt: ['fx/gone.mjs'], importers: {}, namedBy: {} });
      expect(calls.find(a => a[0] === 'grep')).toEqual([...grepPrefix, '-e', 'fx/gone', '--',
        ...exts.map(e => `:(glob)**/*.${e}`), ':(exclude,glob)**/node_modules/**']);
    });
  });

  const error = props => { throw Object.assign(new Error('fixture lookup failure'), props); };
  it.each([
    ['ls-files throws', { intercept: a => a[0] === 'ls-files' && a.includes('--cached') ? error({ status: 2 }) : undefined }],
    ['non-deleted source unreadable', { files: { 'fx/a.mjs': '' }, reader: p => p === 'fx/a.mjs' ? error({ code: 'EACCES' }) : 'export {};' }],
    ['grep exit 2', { grep: () => error({ status: 2 }) }],
    ['grep exit 1 with stdout', { grep: () => error({ status: 1, stdout: 'partial' }) }],
    ['grep killed', { grep: () => error({ status: null, signal: 'SIGKILL' }) }],
    ['grep timed out', { grep: () => error({ code: 'ETIMEDOUT', signal: 'SIGTERM' }) }],
    ['grep missing status', { grep: () => error({}) }],
    ['second grep exit 2', { deleted: [fixture], grep: a => a.includes(`:(glob)scripts/lib/__tests__/**/*.mjs`) ? error({ status: 2 }) : noMatch() }],
    ['missing readRepoFile', { missingReader: true }],
    ['reader returns missing text', { reader: p => p === 'scripts/check-standards.mjs' ? 'export {};' : undefined }],
  ])('lookup error keeps FULL on an idle host: %s', (_name, config) => {
    withTree(config, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'error', exempt: [] });
      expect(result.decision.orphanDeletions.reason).toMatch(/DEL-ORPHAN-1/);
    });
  });

  it.each([{ saturated: true }, { known: false }])('lookup error on a saturated or unknown host stays blocked: %j', host => {
    withTree({ grep: () => error({ status: 2 }) }, ({ gate }) => {
      const result = gate({ saturation: () => host });
      expect(result.decision.mode).toBe('blocked');
      expect(result.command).toBeNull();
    });
  });

  it('opt-out skips the lookup', () => {
    withTree({}, ({ gate, calls }) => {
      const result = gate({ env: { WE_DIFF_TEST_SELECTION: '0' } });
      expect(result.decision.mode).toBe('blocked');
      expect(result.command).toBeNull();
      expect(result.decision.orphanDeletions).toBeUndefined();
      expect(calls.some(a => a[0] === 'grep' || (a[0] === 'ls-files' && a.includes('--cached')))).toBe(false);
    });
  });

  it('unstaged deleted sources in ls-files are excluded from lookup reads', () => {
    withTree({ intercept: a => a[0] === 'ls-files' && a.includes('--cached')
      ? ['fx/gone.mjs', ...guards].join('\n') : undefined }, ({ gate }) => {
      expect(gate().decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: ['fx/gone.mjs'] });
    });
  });

  it.each(['listing', 'source', 'grep', 'argv'])('oversized %s refuses exemption with an operator fallback', kind => {
    const oversized = 'x'.repeat(8 * 1024 * 1024 + 1);
    const config = kind === 'listing' ? { intercept: a => a[0] === 'ls-files' && a.includes('--cached') ? oversized : undefined }
      : kind === 'source' ? { reader: p => p === 'scripts/check-standards.mjs' ? 'export {};' : oversized }
        : kind === 'grep' ? { grep: () => oversized } : { deleted: [`fx/${'x'.repeat(32_000)}.mjs`] };
    withTree(config, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'error', exempt: [] });
      expect(result.decision.orphanDeletions.reason).toContain('explicit affected-test --gate');
    });
  });

  it.each([
    ['deleted source with a relative importer keeps FULL', 'a/gone.mjs', 'a/b.test.mjs', "import '../a/gone.mjs';"],
    ['comment between import and specifier still counts', 'a/gone.mjs', 'a/b.test.mjs', "import /* c */ '../a/gone.mjs';"],
    ['ambiguous specifier keeps FULL', 'lib/x.ts', 'lib/a.test.mjs', "import './x.js';"],
    ['deleted fixture imported by a test keeps FULL', fixture, 'scripts/lib/__tests__/a.test.mjs', "import data from './__fixtures__/gone.json';"],
    ['plain-pass edge survives a comment marker inside a string', 'fx/gone.mjs', 'fx/a.test.mjs', "const glob = '/*'; import './gone.mjs'; const end = '*/';"],
  ])('%s', (_name, deleted, importer, text) => {
    withTree({ deleted: [deleted], files: { [importer]: text } }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions.importers).toEqual({ [deleted]: [importer] });
      expect(result.decision.orphanDeletions.exempt).toEqual([]);
    });
  });

  it('line comments between import tokens keep referenced deletions FULL', () => {
    const files = {
      'fx/side-effect.test.mjs': "const url = 'https://example.invalid'; import // c\n './gone.mjs';",
      'fx/from.test.mjs': "import { x } from /* block */ // c\r\n './gone.mjs';",
      'fx/export.test.mjs': "export { x } from // c\r './gone.mjs';",
      'fx/dynamic.test.mjs': "import /* block */ ( // c\u2028 './gone.mjs' // c\u2029 );",
      'fx/require.test.mjs': "require // c\n ( // c\n './gone.mjs' // c\n );",
      'fx/plain.test.mjs': "const marker = '//'; import './gone.mjs';",
    };
    Object.entries(files).forEach(([importer, text]) => withTree({ files: { [importer]: text } }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: [], namedBy: {},
        importers: { 'fx/gone.mjs': [importer] } });
      const blocked = gate({ saturation: () => ({ saturated: true }) });
      expect(blocked.decision.mode).toBe('blocked');
      expect(blocked.command).toBeNull();
    }));
  });

  it.each([false, true])('deleted source named by a tracked or UNTRACKED test keeps FULL (untracked=%s)', untracked => {
    const test = 'fx/a.test.mjs';
    withTree({ files: { [test]: "const p = 'fx/gone';" }, untracked: untracked ? [test] : [],
      grep: () => record(test, "const p = 'fx/gone';") }, ({ gate, calls }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions.namedBy).toEqual({ 'fx/gone.mjs': [test] });
      expect(calls.find(a => a[0] === 'grep')).toContain('--untracked');
    });
  });

  it('mixed add+delete keeps FULL when the added file imports the deleted path', () => {
    withTree({ changed: ['fx/gone.mjs'], untracked: ['fx/new.mjs'], files: { 'fx/new.mjs': "import './gone.mjs';" } }, ({ gate }) => {
      expect(gate().command).toBe(FULL);
    });
  });

  it('mixed add+delete keeps FULL when the added part is a trigger', () => {
    withTree({ changed: ['fx/gone.mjs', 'package.json'] }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.triggerFiles).toEqual(['package.json']);
      expect(result.decision.orphanDeletions.exempt).toEqual(['fx/gone.mjs']);
    });
  });

  it('orphan deletions plus ordinary edits shrink to the edits related tests', () => {
    const tests = Array.from({ length: 5 }, (_, i) => `fx/__tests__/t${i + 1}.test.mjs`);
    withTree({ changed: ['fx/hub.mjs', 'fx/gone.mjs'], settings: { relatedMaxTests: 3 },
      files: { 'fx/hub.mjs': 'export {};', ...Object.fromEntries(tests.map(t => [t, "import '../hub.mjs';"])) } }, ({ gate, options }) => {
      const result = gate();
      expect(result.decision.selection).toMatchObject({ status: 'selection-truncated', tests: tests.slice(0, 3), droppedCount: 2 });
      expectSelected(result, ['fx/gone.mjs', 'fx/hub.mjs'], tests.slice(0, 3));
      const plan = alwaysRunPlan({ declared: options.fileConfig.alwaysRunTests, fileExists: options.fileExists,
        scanCommands: result.scanCommands, testTimeoutFactor: result.decision.testTimeoutFactor });
      expect(plan).toMatchObject({ files: guards, skipped: [],
        command: `npx vitest run '${guards[0]}' '${guards[1]}'${T3}` });
    });
  });

  it('orphan deletion plus shared-helper edit retains ordinary source tests', () => {
    const helper = 'fx/__tests__/helper.mjs';
    const source = 'fx/live.mjs';
    const tests = ['fx/helper.test.mjs', 'fx/ordinary.test.mjs'];
    const changed = ['fx/gone.mjs', helper, source];
    withTree({ changed, files: {
      [helper]: 'export {};',
      [source]: 'export {};',
      [tests[0]]: "import './__tests__/helper.mjs';",
      [tests[1]]: "import './live.mjs';",
      'fx/unrelated.test.mjs': 'export {};',
    } }, ({ gate, options }) => {
      const result = gate();
      expect(result.decision.mode).toBe('shrink');
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: ['fx/gone.mjs'] });
      expect(result.decision.relatedFiles).toEqual([helper, source]);
      expect(result.decision.selection.tests).toEqual(tests);
      expectSelected(result, changed, tests);
      const plan = alwaysRunPlan({ declared: options.fileConfig.alwaysRunTests, fileExists: options.fileExists,
        scanCommands: result.scanCommands, testTimeoutFactor: result.decision.testTimeoutFactor });
      expect(plan).toMatchObject({ files: guards, skipped: [],
        command: `npx vitest run '${guards[0]}' '${guards[1]}'${T3}` });
    });
  });

  it.each([true, false])('shared-dir helper: sibling naming keeps FULL; another shared root does not (sibling=%s)', sibling => {
    const deleted = 'bun-trial/scripts/conveyor/__tests__/pr-file-test-helpers.mjs';
    const root = 'bun-trial/scripts/conveyor/__tests__/';
    const test = sibling ? `${root}a.test.mjs` : 'scripts/conveyor/__tests__/a.test.mjs';
    withTree({ deleted: [deleted], files: { [test]: "import './pr-file-test-helpers.mjs';" },
      grep: a => sibling && a.includes(`:(glob)${root}**/*.mjs`) ? record(test, "import './pr-file-test-helpers.mjs';") : noMatch() }, ({ gate }) => {
      const result = gate();
      expect(result.decision.mode).toBe(sibling ? 'full' : 'shrink');
      expect(result.decision.orphanDeletions.exempt).toEqual(sibling ? [] : [deleted]);
    });
  });

  it('a warm graphCache cannot hide an unreadable source', () => {
    let unreadable = false;
    withTree({ files: { 'fx/live.mjs': '' }, reader: p => {
      if (unreadable && p === 'fx/live.mjs') throw new Error('EACCES');
      return 'export {};';
    } }, ({ gate, options }) => {
      relatedSelection({ targets: ['fx/live.mjs'], ...options, settings: options.fileConfig });
      unreadable = true;
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions.status).toBe('error');
    });
  });

  it('per-path attribution names only the candidate present in a matching line', () => {
    withTree({ deleted: ['fx/a.mjs', 'fx/b.mjs'], grep: () => record('fx/t.test.mjs', '// fx/a') }, ({ gate }) => {
      const result = gate();
      expect(result.decision.orphanDeletions.namedBy).toEqual({ 'fx/a.mjs': ['fx/t.test.mjs'] });
      expect(result.decision.orphanDeletions.exempt).toEqual(['fx/b.mjs']);
    });
  });

  it('deleted fixture named by a test keeps FULL', () => {
    const test = 'scripts/lib/__tests__/a.test.mjs';
    withTree({ deleted: [fixture], files: { [test]: "const p = '__fixtures__/gone.json';" },
      grep: a => a.includes(':(glob)scripts/lib/__tests__/**/*.mjs') ? record(test, "const p = '__fixtures__/gone.json';") : noMatch() }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions.namedBy).toEqual({ [fixture]: [test] });
    });
  });

  it('orphan deleted fixture shrinks directly under DEL-ORPHAN-1', () => {
    withTree({ deleted: [fixture] }, ({ gate }) => {
      const result = gate();
      expect(result.decision.mode).toBe('shrink');
      expect(result.decision.reasons.join(' ')).toContain('DEL-ORPHAN-1');
      expect(result.decision.reasons.join(' ')).not.toContain('shared helpers/fixtures use the related-test graph');
      expect(result.decision.orphanDeletions.exempt).toEqual([fixture]);
      expect(result.decision.selection).toMatchObject({ status: 'capped-fallback', tests: guards });
      expectSelected(result, [fixture], guards);
    });
  });

  it('malformed grep-1 record keeps every grep-1 candidate non-orphan', () => {
    const deleted = ['fx/a.mjs', 'fx/b.mjs'];
    const raw = 'Binary file fx/blob.json matches';
    withTree({ deleted, grep: () => `${raw}\n` }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: [],
        namedBy: Object.fromEntries(deleted.map(p => [p, [raw]])) });
    });
  });

  it('malformed grep-2 record affects only that roots candidates', () => {
    const deleted = ['r1/__tests__/h1.mjs', 'r2/__tests__/h2.mjs', 'fx/c.mjs'];
    withTree({ deleted, grep: a => a.includes(':(glob)r1/__tests__/**/*.mjs') ? 'junk-without-separators\n' : noMatch() }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions.namedBy).toEqual({ [deleted[0]]: ['junk-without-separators'] });
      expect(result.decision.orphanDeletions.exempt).toEqual(['fx/c.mjs', deleted[1]]);
      expect(result.decision.triggerFiles).toEqual([deleted[0]]);
      expect(result.decision.deletedSourceFiles).toEqual([deleted[0]]);
    });
  });

  it('real git: grep no-match is no match, not an error; an untracked naming test blocks exemption', () => {
    withTree({ realGit: true, files: { 'fx/live.mjs': 'export {};' } }, ({ gate, put }) => {
      const orphan = gate();
      expect(orphan.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: ['fx/gone.mjs'] });
      put('fx/t.test.mjs', "const p = 'fx/gone';");
      const named = gate();
      expect(named.command).toBe(FULL);
      expect(named.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: [], namedBy: { 'fx/gone.mjs': ['fx/t.test.mjs'] } });
    });
  });

  it('real git: overlapping needles leave both candidates non-orphan, including color and column configuration', () => {
    const deleted = ['scripts/lib.mjs', 'lib/verify-lane-gate.mjs'];
    withTree({ realGit: true, deleted, files: { 'x.test.mjs': '// see scripts/lib/verify-lane-gate.mjs' } }, ({ gate, git, calls }) => {
      const plain = gate();
      expect(plain.command).toBe(FULL);
      const namedBy = Object.fromEntries(deleted.map(p => [p, ['x.test.mjs']]));
      expect(plain.decision.orphanDeletions).toMatchObject({ status: 'ok', namedBy, exempt: [] });
      git(['config', 'color.grep', 'always']);
      git(['config', 'grep.column', 'true']);
      const colored = gate();
      expect(colored.command).toBe(FULL);
      expect(colored.decision.orphanDeletions.namedBy).toEqual(namedBy);
      expect(colored.decision.orphanDeletions.exempt).toEqual([]);
      for (const args of calls.filter(a => a[0] === 'grep')) {
        expect(args).toContain('--no-color');
        expect(args).toContain('--no-column');
      }
    });
  });

  it('real git: a glob metacharacter in the shared root is escaped', () => {
    const deleted = 'pkg[1]/__tests__/__fixtures__/gone.json';
    const test = 'pkg[1]/__tests__/a.test.mjs';
    withTree({ realGit: true, deleted: [deleted], files: { [test]: "const p = '__fixtures__/gone.json';",
      'pkg1/__tests__/b.test.mjs': "const p = '__fixtures__/gone.json';" } }, ({ gate, calls }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: [], namedBy: { [deleted]: [test] } });
      expect(calls.filter(a => a[0] === 'grep')[1]).toEqual([...grepPrefix, '-e', '__fixtures__/gone.json', '--',
        ...exts.map(e => `:(glob)pkg\\[1\\]/__tests__/**/*.${e}`), ':(exclude,glob)**/node_modules/**']);
    });
  });

  it('real git: a binary file naming a deleted path keeps it non-orphan', () => {
    withTree({ realGit: true, files: { 'fx/blob.json': 'x\0y fx/gone z' } }, ({ gate }) => {
      const result = gate();
      expect(result.command).toBe(FULL);
      expect(result.decision.orphanDeletions).toMatchObject({ status: 'ok', exempt: [],
        namedBy: { 'fx/gone.mjs': ['Binary file fx/blob.json matches'] } });
    });
  });
});

it('untrusted standards script and missing sibling validator both refuse fallback', () => {
  const root = mkdtempSync(join(tmpdir(), 'verify-fallback-harden-'));
  try {
    for (const scripts of [{ test: 'vitest run', 'check:standards': 'node hostile.mjs' }, { test: 'vitest run' }]) {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts }));
      const gate = resolveDefaultGate({
        fileConfig: null, env: TODAY,
        runGit: fakeGit(['package.json'], { origin: 'git@github.com:plateauapp/plateau-app.git' }),
        saturation: () => ({ saturated: false, known: true, reason: 'fixture idle host' }),
        scripts: Object.keys(scripts),
        fileExists: p => existsSync(join(root, p)),
        readRepoFile: p => readFileSync(join(root, p), 'utf8'),
      });
      expect.soft(gate.command).toBeNull();
      expect.soft(gate.decision.mode).toBe('blocked');
      expect.soft(gate.decision.reasons.join(' ')).toMatch(/validator.*(missing|unreadable)/i);
      expect(existsSync(join(root, '.git', '.lane-verify'))).toBe(false);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it.each([
  ['empty validator', () => ''],
  ['whitespace-only validator', () => ' \t\r\n'],
  ['unreadable validator (reader error)', () => { throw new Error('fixture: validator permission denied'); }],
])('%s refuses broad fallback', (_name, readRepoFile) => {
  const gate = resolveDefaultGate({
    fileConfig: null, env: TODAY,
    runGit: fakeGit(['package.json'], { origin: 'git@github.com:plateauapp/plateau-app.git' }),
    saturation: () => ({ saturated: false, known: true, reason: 'fixture idle host' }),
    scripts: ['test', 'check:standards'],
    fileExists: () => true,
    readRepoFile,
  });
  expect(gate.command).toBeNull();
  expect(gate.decision.mode).toBe('blocked');
  expect(gate.decision.reasons.join(' ')).toMatch(/validator.*(missing|unreadable)/i);
});

describe('broad selection host policy', () => {
  const FALLBACK_GATE = 'npx vitest run && node scripts/check-standards.mjs';
  const idle = () => ({ saturated: false, known: true, reason: 'idle host' });
  it('negative: removed standards script cannot bypass mandatory unscoped standards', () => {
    const gate = resolveDefaultGate({ fileConfig: null, env: { ...TODAY, WE_VERIFY_STANDARDS: 'ci-only' },
      runGit: fakeGit(['package.json']), saturation: idle, scripts: ['test:unit'] });
    expect(gate.standardsCommand).toBe('node scripts/check-standards.mjs');
    expect(gate.decision.standards).toMatchObject({ run: true, scoped: false });
    expect(gate.command).toBe('npx vitest run && node scripts/check-standards.mjs');
  });

  it('negative: neutered or absent npm test scripts cannot bypass the repo Vitest config', () => {
    for (const scripts of [[], ['test'], ['test:unit'], ['test', 'test:unit', 'check:standards']]) {
      const gate = resolveDefaultGate({ fileConfig: null, env: TODAY,
        runGit: fakeGit(['package.json']), saturation: idle, scripts });
      expect(gate.testCommand).toBe('npx vitest run');
      expect(gate.command).toBe('npx vitest run && node scripts/check-standards.mjs');
    }
  });

  it('package.json change on an idle host selects the full suite, not a refusal', () => {
    const gate = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']), saturation: idle });
    expect(gate.decision.mode).toBe('full');
    expect(gate.command).toBe(FALLBACK_GATE);
    expect(gate.testCommand).toBe('npx vitest run');
    expect(gate.standardsCommand).toBe('node scripts/check-standards.mjs');
    expect(phaseAdmissionKind({ phase: 'vitest', decision: gate.decision, env: TODAY, fileConfig: null })).toEqual({ kind: 'other', lane: 'slow' });
  });

  const kinds = [
    ['package.json', () => fakeGit(['package.json'])],
    ['fixture', () => fakeGit(['scripts/__tests__/fixtures/shared.json'])],
    ['unknown diff', () => () => { throw Error('unreadable diff'); }],
    ['empty diff', () => fakeGit([])],
    ['deletion', () => fakeGit(['scripts/gone.mjs'], { deleted: ['scripts/gone.mjs'] })],
  ];
  it.each(kinds.flatMap(([kind, git]) => [false, true].map(saturated => ({ kind, git, saturated }))))(
    '$kind × saturated=$saturated has a runnable command or allows ci-only', ({ git, saturated }) => {
      const saturation = () => ({ saturated, known: true, reason: 'test host' });
      const gate = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: git(), saturation });
      const deferred = ciOnlyDecision({ verify: 'ci-only', mode: 'park', saturation });
      expect(Boolean(gate.command?.trim()) || deferred.ok).toBe(true);
      if (saturated && gate.decision.mode !== 'shrink') {
        expect(gate.decision.mode).toBe('blocked');
        expect(gate.command).toBeNull();
        expect(deferred.ok).toBe(true);
      }
      if (!saturated && gate.decision.mode !== 'shrink') expect(gate.command).toBe(FALLBACK_GATE);
    });

  it.each([['test'], ['test:unit'], ['test', 'test:unit', 'check:standards']])(
    'idle full fallback bypasses checkout script names %s', (...scripts) => {
      expect(resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']),
        saturation: idle, scripts }).command).toBe(FALLBACK_GATE);
    });

  it('idle full fallback keeps unscoped standards even when selected policy skips them', () => {
    const gate = resolveDefaultGate({ fileConfig: null, env: { ...TODAY, WE_VERIFY_STANDARDS: 'ci-only' },
      runGit: fakeGit(['package.json']), saturation: idle });
    expect(gate.command).toBe(FALLBACK_GATE);
    expect(gate.decision.standards).toMatchObject({ run: true, scoped: false });
  });

  it('missing full test script still runs direct tests and mandatory standards', () => {
    const gate = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']),
      saturation: idle, scripts: ['check:standards'] });
    expect(gate.command).toBe(FALLBACK_GATE);
    expect(gate.decision).toMatchObject({ mode: 'full', standards: { run: true, scoped: false } });
  });

  it('sibling checkout without check-standards.mjs never runs that path; uses own script or skips with a reason', () => {
    const noWe = (p) => p !== 'scripts/check-standards.mjs';
    const pa = { origin: 'git@github.com:plateauapp/plateau-app.git' };
    const own = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json'], pa),
      saturation: idle, scripts: ['test', 'check:standards'], fileExists: noWe });
    expect(own.command).toBe('npx vitest run && npm run check:standards');
    // fail closed: WE (validator deleted), unknown origin, or unreadable origin never skip standards
    for (const origin of ['https://github.com/web-everything/web-everything.git', 'https://github.com/x/unknown.git', null]) {
      const closed = resolveDefaultGate({ fileConfig: null, env: { ...TODAY, WE_VERIFY_STANDARDS: 'always' },
        runGit: fakeGit(['package.json'], { origin }), saturation: idle, scripts: ['test'], fileExists: noWe });
      expect(closed.command).toBe(FALLBACK_GATE);
    }
    const none = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json'], pa),
      saturation: idle, scripts: ['test'], fileExists: noWe });
    expect(none.command).toBe('npx vitest run');
    expect(none.command).not.toContain('check-standards.mjs');
    expect(none.standardsCommand).toBeNull();
    expect(none.decision.standards).toMatchObject({ run: false });
    expect(none.gateReasons.join(' ')).toContain('standards step SKIPPED');
    const we = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']),
      saturation: idle, scripts: ['test'], fileExists: () => true });
    expect(we.command).toBe(FALLBACK_GATE);
  });

  it.each([
    'https://github.com/plateauapp/plateau-app.git',
    'https://github.com/PlateauApp/plateau-app.git',
    'git@github.com:PlateauApp/Plateau-App.git',
    'ssh://git@github.com/FRONTIER-UI/FrontierUI.git',
    'https://github.com/Chalbert/Plateau-App.git',
    'https://github.com/plateauapp/plateau-app.git/',
    'https://github.com/plateauapp/plateau-app/',
    'https://github.com/PlateauApp/Plateau-App.git///',
    'git@github.com:PlateauApp/Plateau-App.git/',
    'ssh://git@github.com/FRONTIER-UI/FrontierUI.git/',
    'ssh://git@GITHUB.COM:22/FRONTIER-UI/FrontierUI.GIT/',
    'https://github.com/Chalbert/Plateau-App.git/',
    '  https://github.com/plateauapp/plateau-app.git/\n',
  ])('normalized sibling origin preserves its own standards script: %s', origin => {
    const gate = resolveDefaultGate({ fileConfig: null, env: TODAY,
      runGit: fakeGit(['package.json'], { origin }), saturation: idle,
      scripts: ['test', 'check:standards'], fileExists: p => p !== 'scripts/check-standards.mjs' });
    expect(gate.command).toBe('npx vitest run && npm run check:standards');
    expect(gate.standardsCommand).toBe('npm run check:standards');
    expect(gate.decision.standards).toMatchObject({ run: true, scoped: false });
    const skipped = resolveDefaultGate({ fileConfig: null, env: TODAY,
      runGit: fakeGit(['package.json'], { origin }), saturation: idle,
      scripts: ['test'], fileExists: p => p !== 'scripts/check-standards.mjs' });
    expect(skipped.command).toBe('npx vitest run');
    expect(skipped.standardsCommand).toBeNull();
    expect(skipped.decision.standards).toMatchObject({ run: false, reason: expect.stringContaining('SKIPPED') });
    expect(skipped.gateReasons.join(' ')).toContain('standards step SKIPPED');
  });

  it.each([
    'https://github.com/web-everything/web-everything.git/',
    'https://github.com/Chalbert/Web-Everything.git///',
    'https://github.com/x/unknown.git/',
    'https://example.com/plateauapp/plateau-app.git/',
    'https://github.com.evil.example/plateauapp/plateau-app.git/',
    'file:///plateauapp/plateau-app.git/',
    '/plateauapp/plateau-app.git/',
    'https://github.com/other/plateauapp/plateau-app.git/',
    null,
  ])('unrecognized or WE origin keeps mandatory direct standards: %s', origin => {
    const gate = resolveDefaultGate({ fileConfig: null, env: TODAY,
      runGit: fakeGit(['package.json'], { origin }), saturation: idle,
      scripts: ['test', 'check:standards'], fileExists: p => p !== 'scripts/check-standards.mjs' });
    expect(gate.command).toBe(FALLBACK_GATE);
    expect(gate.standardsCommand).toBe('node scripts/check-standards.mjs');
    expect(gate.decision.standards).toMatchObject({ run: true, scoped: false });
  });

  it.each([
    ['without fileExists', undefined],
    ['with the WE standards file present', () => true],
  ].flatMap(([label, fileExists]) => [
    [label, fileExists, 'https://github.com/plateauapp/plateau-app.git'],
    [label, fileExists, 'https://github.com/plateauapp/plateau-app.git/'],
  ]))('known sibling %s keeps mandatory direct standards (%s, %s)', (_label, fileExists, origin) => {
    const gate = resolveDefaultGate({ fileConfig: null, env: { ...TODAY, WE_VERIFY_STANDARDS: 'ci-only' },
      runGit: fakeGit(['package.json'], { origin }),
      saturation: idle, scripts: ['test', 'check:standards'], fileExists });
    expect(gate.command).toBe(FALLBACK_GATE);
    expect(gate.standardsCommand).toBe('node scripts/check-standards.mjs');
    expect(gate.decision.standards).toMatchObject({ run: true, scoped: false });
  });

  it('oversized targets still refuse on an idle host with an explicit gate fallback', () => {
    const gate = resolveDefaultGate({ fileConfig: null, env: TODAY, saturation: idle,
      runGit: fakeGit(Array.from({ length: MAX_RELATED_TARGETS + 1 }, (_, i) => `scripts/m${i}.mjs`)) });
    expect(gate).toMatchObject({ command: null, decision: { mode: 'blocked' } });
    expect(gate.decision.reasons.join(' ')).toContain('explicit affected-test --gate');
  });

  it('push default still refuses the idle-host full fallback', () => {
    expect(resolvePushDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']), saturation: idle }))
      .toMatchObject({ command: null, exitCode: 2 });
  });

  it('opt-out still refuses on an idle host', () => {
    expect(resolveDefaultGate({ fileConfig: null, env: { ...TODAY, WE_DIFF_TEST_SELECTION: '0' },
      runGit: fakeGit(['package.json']), saturation: idle })).toMatchObject({ command: null, decision: { mode: 'blocked' } });
  });

  it('unreadable saturation refuses with an operator fallback', () => {
    for (const saturation of [() => null, () => ({}), () => ({ saturated: false }), () => { throw Error('probe failed'); }]) {
      const gate = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']), saturation });
      expect(gate).toMatchObject({ command: null, decision: { mode: 'blocked' } });
      expect(gate.decision.reasons.join(' ')).toContain('explicit affected-test --gate');
    }
  });

  it('unknown CPU evidence with a package.json change stays blocked', () => {
    const saturation = () => hostSaturation({ collect: () => ({}), admission: () => ({ admitted: true }) });
    expect(saturation()).toMatchObject({ saturated: false, known: false });
    const gate = resolveDefaultGate({ fileConfig: null, env: TODAY, runGit: fakeGit(['package.json']), saturation });
    expect(gate).toMatchObject({ command: null, decision: { mode: 'blocked' } });
    expect(gate.decision.reasons.join(' ')).toContain('explicit affected-test --gate');
  });
});

it('R984 preserves whitespace in tracked, deleted and untracked changed-file names', () => {
  const result = localChangedSet({ runGit: fakeGit(['notes.md ', ' leading.md'],
    { deleted: ['deleted.md '], untracked: [' new.md '] }) });
  expect(result.changedFiles).toEqual([' leading.md', ' new.md ', 'notes.md ']);
  expect(result.deletedFiles).toEqual(['deleted.md ']);
  expect(result.untrackedFiles).toEqual([' new.md ']);
});

// PR 7008 red team: Git C-quotes non-ASCII, quote, backslash and control-byte paths by default
// (core.quotePath). Every changed-file reader must hand callers the real filename.
it('decodes Git-quoted tracked, deleted and untracked changed-file names', () => {
  const result = localChangedSet({ runGit: fakeGit(['"docs/caf\\303\\251.md"', '"a\\"b\\\\c.md"'],
    { deleted: ['"gone\\tfile.md"'], untracked: ['"new\\nline.md"', 'plain.md'] }) });
  expect(result.changedFiles).toEqual(['a"b\\c.md', 'docs/café.md', 'new\nline.md', 'plain.md']);
  expect(result.deletedFiles).toEqual(['gone\tfile.md']);
  expect(result.untrackedFiles).toEqual(['new\nline.md', 'plain.md']);
});

it('reads real Git output for Unicode changed files as paths that exist on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'quoted-path-'));
  try {
    const git = (args) => execSync(`git ${args.map((a) => `'${a}'`).join(' ')}`, { cwd: dir, encoding: 'utf8' });
    git(['init', '-q']);
    git(['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'base']);
    git(['config', 'core.quotePath', 'true']);
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'café.md'), 'neutral\n');
    writeFileSync(join(dir, 'tracked-é.md'), 'one\n');
    git(['add', 'tracked-é.md']);
    const result = localChangedSet({ base: 'HEAD', runGit: git });
    expect(result.changedFiles.map((f) => f.normalize('NFC'))).toEqual(['docs/café.md', 'tracked-é.md']);
    for (const file of result.changedFiles) expect(readFileSync(join(dir, file), 'utf8')).toBeTruthy();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('classifies a Git-quoted Unicode backlog card by its real path', () => {
  const runGit = (args) => {
    if (args[0] === 'merge-base') return 'deadbeef';
    if (args[0] === 'diff') return '"backlog/100-caf\\303\\251.md"\n';
    if (args[0] === 'ls-files') return '';
    throw new Error(`unexpected git invocation in test: ${args.join(' ')}`);
  };
  expect(localDiffIsCardOnly({ runGit })).toBe(true);
});

describe('#4540 — untracked lane scratch selection', () => {
  it('filters scratch before both related targets and reference discovery, preserving standards inputs', () => {
    const grepCalls = [];
    const git = fakeGit(['scripts/example.mjs'], {
      untracked: ['.commit-msg.txt'],
      grepHits: {
        '.commit-msg.txt': ['scripts/scratch.test.mjs'],
        'example.mjs': ['scripts/example.test.mjs'],
      },
    });
    const { command, decision } = resolveDefaultGate({ fileConfig: null,
      runGit: (args) => { if (args[0] === 'grep') grepCalls.push(args); return git(args); },
      env: TODAY,
    });
    expect.soft(grepCalls.flat()).not.toContain('.commit-msg.txt');
    expect.soft(decision.relatedFiles).toEqual(['scripts/example.mjs']);
    expect.soft(decision.targets).toEqual(['scripts/example.mjs', 'scripts/example.test.mjs']);
    expect.soft(decision.referencedTests).toEqual(['scripts/example.test.mjs']);
    expect(decision.changedFiles).toEqual(['.commit-msg.txt', 'scripts/example.mjs']);
    expect(command).toBe("npx vitest run 'scripts/example.test.mjs' --passWithNoTests && npm run check:standards -- --local --files='.commit-msg.txt,scripts/example.mjs'");
  });
  it('scratch-only skips successfully without grep, while opt-out requires an explicit gate', () => {
    for (const optOut of [false, true]) {
      const git = fakeGit([], { untracked: ['.commit-msg.txt'] });
      const { command, decision } = resolveDefaultGate({ fileConfig: null,
        runGit: (args) => { expect(args[0]).not.toBe('grep'); return git(args); },
        env: optOut ? { ...TODAY, WE_DIFF_TEST_SELECTION: '0' } : TODAY,
      });
      expect(decision.changedFiles).toEqual(['.commit-msg.txt']);
      expect(decision).toMatchObject({ mode: optOut ? 'blocked' : 'shrink', relatedFiles: [], triggerFiles: [], deletedSourceFiles: [], targets: [], referencedTests: [] });
      if (!optOut) expect(command.split(' && ')[1]).toBe("npm run check:standards -- --local --files='.commit-msg.txt'");
      if (optOut) expect(command).toBeNull();
      else {
        expect(decision.reasons.join(' ')).toMatch(/scratch only/);
        expect(execSync(command.split(' && ')[0], { encoding: 'utf8' })).toContain('no selected or named test suites; CI owns exhaustive verification');
      }
    }
  });

  it('uses shared full-path patterns without excluding nested names, unknown names or directory children', () => {
    const scratch = LANE_RELEASE_LITTER_ALLOWLIST.filter((p) => !p.endsWith('/')).map((p) => p.replaceAll('*', '4540'));
    const retained = ['scripts/.commit-msg.txt', '.unknown-scratch-4540.txt', '.conveyor/state.json'];
    const { decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit([], { untracked: [...scratch, ...retained] }), env: TODAY });
    expect(decision.targets).toEqual([...retained].sort());
    expect(decision.changedFiles).toEqual([...new Set([...scratch, ...retained])].sort());
  });

  it.each([false, true])('preserves an allowlisted name when tracked (untracked=%s)', (untracked) => {
    const file = '.pr-body.md';
    const { decision } = resolveDefaultGate({ fileConfig: null,
      runGit: fakeGit(untracked ? [] : [file], { untracked: untracked ? [file] : [] }), env: TODAY,
    });
    expect(decision.targets).toEqual(untracked ? [] : [file]);
    expect(decision.relatedFiles).toEqual(untracked ? [] : [file]);
    expect(decision.changedFiles).toEqual([file]);
  });

  it.each([
    ['package.json', [], 'blocked', true],
    ['scripts/gone.mjs', ['scripts/gone.mjs'], 'blocked', true],
    ['backlog/100-example.md', [], 'shrink', false],
    ['scripts/lib/review-escalation.mjs', [], 'shrink', false],
    ['.pr-body.md', ['.pr-body.md'], 'shrink', true],
  ])('preserves selection and standards for scratch plus %s', (file, deleted, mode, scoped) => {
    const { decision, command } = resolveDefaultGate({ fileConfig: null,
      runGit: fakeGit([file], { deleted, untracked: ['.commit-msg.txt'] }), env: TODAY,
    });
    expect(decision.mode).toBe(mode);
    expect(decision.changedFiles).toEqual(['.commit-msg.txt', file].sort());
    expect(decision.targets).not.toContain('.commit-msg.txt');
    expect(decision.targets).not.toContain(deleted[0]);
    if (mode === 'blocked') { expect(command).toBeNull(); return; }
    expect(command.includes('--local --files=')).toBe(scoped);
    if (scoped) expect(command).toContain("--files='" + ['.commit-msg.txt', file].sort().join(',') + "'");
    if (file === 'package.json') expect(decision.triggerFiles).toEqual([file]);
    if (file === 'scripts/gone.mjs') expect(decision.deletedSourceFiles).toEqual([file]);
  });

  it('applies the target limit after scratch filtering and reference expansion', () => {
    const pattern = LANE_RELEASE_LITTER_ALLOWLIST.find((p) => p.includes('*'));
    const scratch = Array.from({ length: MAX_RELATED_TARGETS }, (_, i) => pattern.replaceAll('*', String(i)));
    const files = Array.from({ length: MAX_RELATED_TARGETS - 1 }, (_, i) => 'scripts/m' + i + '.mjs');
    for (const extra of [1, 2]) {
      const refs = Array.from({ length: extra }, (_, i) => 'scripts/ref' + i + '.test.mjs');
      const { decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(files, { untracked: scratch, grepHits: { 'm0.mjs': refs } }), env: TODAY });
      expect(decision.mode).toBe(extra === 1 ? 'shrink' : 'blocked');
      expect(decision.targets).toHaveLength(MAX_RELATED_TARGETS - 1 + extra);
    }
  });

});

describe('resolveDefaultGate (xpnhz4o) — the LOCAL gate runs only the diff-selected tests', () => {
  it('a scripts/ change (the everyday PR) SELECTS: an explicit list of the tests naming it, never `npm run test:unit`', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null,
      runGit: fakeGit(['scripts/verify-lane.mjs'], { grepHits: { 'verify-lane.mjs': ['scripts/__tests__/verify-lane.test.mjs'] } }),
      env: TODAY,
    });
    expect(decision.mode).toBe('shrink');
    expect(decision.referencedTests).toEqual(['scripts/__tests__/verify-lane.test.mjs']);
    expect(command).toBe("npx vitest run 'scripts/__tests__/verify-lane.test.mjs' --passWithNoTests && npm run check:standards -- --local --files='scripts/verify-lane.mjs'");
    expect(command).not.toContain('test:unit');
  });

  it('a docs-only diff selects (and passes with no tests) and scopes check:standards (#1937)', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['docs/readme.md']), env: TODAY });
    expect(decision.mode).toBe('shrink');
    expect(command).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification' && npm run check:standards -- --local --files='docs/readme.md'");
  });

  it('keys on the WORKING TREE: uncommitted and untracked files are in the selection (a fixer gates before committing)', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/a.mjs'], { untracked: ['scripts/__tests__/a-new.test.mjs'] }), env: TODAY });
    expect(decision.mode).toBe('shrink');
    expect(decision.changedFiles).toEqual(['scripts/__tests__/a-new.test.mjs', 'scripts/a.mjs']);
    expect(command.split(' && ')[0]).toBe("npx vitest run 'scripts/__tests__/a-new.test.mjs' --passWithNoTests");
  });

  it.each([
    ['package.json'], ['package-lock.json'], ['vitest.config.ts'], ['vitest.setup.ts'], ['vitest.shared.ts'],
    ['tsconfig.json'],
  ])('FALLBACK: %s (config / setup / dependency / shared test helper) blocks automatic full-suite escalation and says why', (file) => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/a.mjs', file]), env: TODAY });
    expect(decision.mode).toBe('blocked');
    expect(decision.triggerFiles).toEqual([file]);
    expect(decision.reasons.join(' ')).toContain(file);
    expect(command).toBeNull();
  });

  it('FALLBACK: a deleted source file requires an explicit gate (its importers are unfindable); a deleted TEST file does not', () => {
    const src = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/gone.mjs'], { deleted: ['scripts/gone.mjs'] }), env: TODAY });
    expect(src.decision.mode).toBe('blocked');
    expect(src.decision.deletedSourceFiles).toEqual(['scripts/gone.mjs']);
    const test = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/a.mjs', 'scripts/__tests__/gone.test.mjs'], { deleted: ['scripts/__tests__/gone.test.mjs'] }), env: TODAY });
    expect(test.decision.mode).toBe('shrink');
    expect(test.command.split(' && ')[0]).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
  });

  it('PR #2680 review — a diff of ONLY deleted non-source files never emits a target-less `vitest related` (a false red)', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['docs/obsolete.md'], { deleted: ['docs/obsolete.md'] }), env: TODAY });
    expect(decision.mode).toBe('shrink');
    expect(decision.targets).toEqual([]);
    expect(command).not.toMatch(/vitest related\s+--run/);
    expect(command.split(' && ')[0]).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
  });

  it('PR #2680 review — reference discovery greps every vitest test suffix (jsx / cts included)', () => {
    let seen = null;
    const git = fakeGit(['scripts/tool.mjs']);
    resolveDefaultGate({ fileConfig: null, runGit: (args) => { if (args[0] === 'grep') seen = args; return git(args); }, env: TODAY });
    for (const spec of ['*.test.ts', '*.test.tsx', '*.test.jsx', '*.test.mjs', '*.test.cjs', '*.test.cts']) expect(seen).toContain(spec);
  });

  it('perf card 5: a code PR plus ONLY its own card keeps check:standards SCOPED (card included in --files)', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/tool.mjs', 'backlog/100-example.md']), env: TODAY });
    expect(decision.standards.scoped).toBe(true);
    expect(command).toContain("npm run check:standards -- --local --files='backlog/100-example.md,scripts/tool.mjs'");
  });

  it('perf card 5: a code PR touching two cards keeps check:standards UNSCOPED', () => {
    const { command } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/tool.mjs', 'backlog/100-a.md', 'backlog/101-b.md']), env: TODAY });
    expect(command).toMatch(/npm run check:standards$/);
  });

  it('a backlog/ card selects for vitest but keeps check:standards UNSCOPED (the #1937/#3395 margin), and never greps ~140 fixture tests for `backlog`', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['backlog/100-example.md'], { grepHits: { backlog: ['x.test.mjs'] } }), env: TODAY });
    expect(decision.mode).toBe('shrink');
    expect(decision.referencedTests).toEqual([]);
    expect(command).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification' && npm run check:standards");
  });

  it('a change under a glob-discovered root (demos/) adds the tests that name the root', () => {
    const { decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['demos/loan/app.ts'], { grepHits: { demos: ['scripts/__tests__/demo-registry.test.mjs'] } }), env: TODAY });
    expect(decision.referencedTests).toEqual(['scripts/__tests__/demo-registry.test.mjs']);
  });

  it('a gate-self/policy-core path keeps check:standards unscoped (the gate sees the whole-repo signal on a change to itself)', () => {
    const { command } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/lib/review-escalation.mjs']), env: TODAY });
    expect(command).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification' && npm run check:standards");
  });

  it('an explicit opt-out (WE_DIFF_TEST_SELECTION=0) requires an explicit gate', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['docs/readme.md']), env: { ...TODAY, WE_DIFF_TEST_SELECTION: '0' } });
    expect(decision.mode).toBe('blocked');
    expect(command).toBeNull();
  });

  it('FAIL-SAFE: a git failure (no computable diff) requires an explicit affected-test gate, never shrinks or scopes', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: () => { throw new Error('no such ref'); }, env: TODAY });
    expect(decision.mode).toBe('blocked');
    expect(decision.changedFiles).toBe(null);
    expect(command).toBeNull();
  });

  it('FAIL-SAFE: an empty changed set requires an explicit affected-test gate', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit([]), env: TODAY });
    expect(decision.mode).toBe('blocked');
    expect(decision.changedFiles).toEqual([]);
    expect(command).toBeNull();
  });

  it('a diff too large to pass to `vitest related` (over MAX_RELATED_TARGETS) blocks full-suite escalation and says so', () => {
    const many = Array.from({ length: MAX_RELATED_TARGETS + 1 }, (_, i) => `scripts/m${i}.mjs`);
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(many), env: TODAY });
    expect(decision.mode).toBe('blocked');
    expect(decision.reasons.join(' ')).toMatch(/limit 300/);
    expect(command).toBeNull();
  });

  it('describeGate SAYS which it was: SELECTED with counts, or FULL SUITE (fallback) with the reason', () => {
    const sel = describeGate(resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/a.mjs']), env: TODAY }));
    expect(sel).toMatch(/^verify-lane gate: SELECTED tests only — 1 changed path/);
    expect(sel).toContain('CI still runs the full suite');
    const full = describeGate(resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['package.json']), env: TODAY }));
    expect(full).toMatch(/^verify-lane gate: BLOCKED selection/);
    expect(full).toContain('package.json');
    expect(full).toContain('No local full suite');
  });

  it('describeGate identifies the configured full gate and includes its reason, selection mode and command', () => {
    const full = describeGate({
      command: FULL_GATE,
      decision: {
        mode: 'full',
        reasons: ['build.finalGate=full — the whole unit tier plus standards'],
        selectionMode: { mode: 'pr', reason: 'build.finalGate=full' },
      },
    });
    expect(full).toMatch(/^verify-lane gate: FULL — the whole unit tier plus standards/);
    expect(full).toContain('  - build.finalGate=full');
    expect(full).toContain('  selection mode: pr — whole PR diff vs origin/main (build.finalGate=full)');
    expect(full).toContain(`  command: ${FULL_GATE}`);
    expect(full).not.toContain('fallback');
  });
});

// #3919 — the gate must only name npm scripts the TARGET checkout has (real package.json script-name sets).
const WE_SCRIPTS = ['test:unit', 'check:standards', 'test', 'build'];
const FRONTIERUI_SCRIPTS = ['dev', 'build', 'test', 'test:unit', 'test:e2e', 'test:coverage', 'check:standards'];
const PLATEAU_APP_SCRIPTS = ['start', 'build', 'preview', 'test', 'check:render-conformance', 'test:e2e', 'explore'];

describe('resolveDefaultGate per-repo scripts (#3919) — only run the npm scripts the checkout actually has', () => {
  const cases = [
    { name: 'shrinkable diff', files: ['docs/readme.md'] },
    { name: 'full + scoped', files: ['package.json'] },
    { name: 'full + unscoped (backlog)', files: ['backlog/100-example.md'] },
    { name: 'empty diff', files: [] },
  ];

  it.each(cases)('a WE checkout ($name) gets the byte-for-byte unchanged command vs. no scripts injected', ({ files }) => {
    const legacy = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(files), env: TODAY });
    const we = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(files), env: TODAY, scripts: WE_SCRIPTS });
    expect(we.command).toBe(legacy.command);
    expect(we.gateReasons).toEqual([]);
  });

  it('a WE checkout with an empty diff requires an explicit gate', () => {
    expect(resolveDefaultGate({ fileConfig: null, runGit: fakeGit([]), env: TODAY, scripts: WE_SCRIPTS }).command).toBeNull();
  });

  it.each(cases)('a frontierui checkout ($name) has test:unit + check:standards, so its gate is unchanged too', ({ files }) => {
    const legacy = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(files), env: TODAY });
    expect(resolveDefaultGate({ fileConfig: null, runGit: fakeGit(files), env: TODAY, scripts: FRONTIERUI_SCRIPTS }).command).toBe(legacy.command);
  });

  it.each(cases)('a plateau-app checkout ($name) keeps capped test selection and skips the missing check:standards', ({ files }) => {
    const { command, gateReasons, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(files), env: TODAY, scripts: PLATEAU_APP_SCRIPTS });
    if (decision.mode === 'blocked') { expect(command).toBeNull(); return; }
    expect(command.split(' && ')[0]).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
    expect(command).not.toContain('npm test');
    expect(command).not.toContain('test:unit');
    expect(command).not.toContain('check:standards');
    expect(gateReasons.join(' ')).toMatch(/no `test:unit`.*related/);
    expect(gateReasons.join(' ')).toMatch(/no `check:standards`/);
  });

  it('a plateau-app checkout with an uncommitted edit also keeps capped test selection', () => {
    const { command } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['docs/readme.md'], { untracked: ['src/x.ts'] }), env: TODAY, scripts: PLATEAU_APP_SCRIPTS });
    expect(command.split(' && ')[0]).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
    expect(command).not.toContain('npm test');
  });

  it('a checkout with check:standards but no test:unit keeps the (scoped) health gate after capped test selection', () => {
    const { command } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['src/a.ts']), env: TODAY, scripts: ['test', 'check:standards'] });
    expect(command).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification' && npm run check:standards -- --local --files='src/a.ts'");
  });

  it('a checkout with no test/test:unit/check:standards script skips BOTH halves with an explicit reason, never a missing-script failure', () => {
    const { command, gateReasons } = composeGate({ vitestCmd: 'npm run test:unit', checkStandardsCmd: 'npm run check:standards', scripts: ['build'] });
    expect(command).toMatch(/^echo /);
    expect(command).not.toMatch(/npm (run|test)/);
    expect(gateReasons).toHaveLength(2);
    expect(gateReasons.join(' ')).toMatch(/test half skipped/);
  });
});

describe('canScopeCheckStandards (#3395) — the check:standards-scoping predicate in isolation', () => {
  it('is false for null (unreadable/unknown diff)', () => {
    expect(canScopeCheckStandards(null)).toBe(false);
  });

  it('is false for an empty changed set', () => {
    expect(canScopeCheckStandards([])).toBe(false);
  });

  it('is false when the changed files include backlog/ beyond one own card', () => {
    expect(canScopeCheckStandards(['docs/readme.md', 'backlog/100-example.md', 'backlog/101-other.md'])).toBe(false);
    expect(canScopeCheckStandards(['backlog/100-example.md'])).toBe(false);
  });

  it('is false when any changed file is a gate-self/policy-core path', () => {
    expect(canScopeCheckStandards(['scripts/lib/review-escalation.mjs'])).toBe(false);
  });

  it('perf card 5: a code PR whose ONLY backlog file is its own card may scope', () => {
    expect(canScopeCheckStandards(['scripts/lib/x.mjs', 'backlog/100-own-card.md'])).toBe(true);
    expect(canScopeCheckStandards(['scripts/lib/__tests__/x.test.mjs', 'scripts/lib/x.mjs', 'backlog/zz9-own-card.md'])).toBe(true);
  });

  it('perf card 5: every other backlog shape keeps the unscoped run', () => {
    expect(canScopeCheckStandards(['backlog/100-a.md'])).toBe(false); // card-only: no code file
    expect(canScopeCheckStandards(['scripts/x.mjs', 'backlog/100-a.md', 'backlog/101-b.md'])).toBe(false); // two cards
    expect(canScopeCheckStandards(['scripts/x.mjs', 'backlog/100-a.md'], ['backlog/100-a.md'])).toBe(false); // card deleted
    expect(canScopeCheckStandards(['scripts/x.mjs', 'backlog/sub/100-a.md'])).toBe(false); // not a top-level card
    expect(canScopeCheckStandards(['scripts/x.mjs', 'backlog/notes.txt'])).toBe(false); // not a card file
    expect(canScopeCheckStandards(['scripts/lib/review-escalation.mjs', 'backlog/100-a.md'])).toBe(false); // policy-core still wins
  });

  it('is true for a non-empty changed set touching neither surface, even a blast-radius `scripts/` path outside the policy-core roster', () => {
    expect(canScopeCheckStandards(['scripts/verify-lane.mjs', 'package.json'])).toBe(true);
  });
});

/**
 * laneRelevantChangeSince (#4296) — the "what changed since the marker was recorded, and does it still matter"
 * computation the finish-guard reuses so a no-op merge of `base` (conflicting only OUTSIDE the lane's own
 * touch-set) does not force a fresh full re-verify. A synthetic COMMIT-graph git fake (distinct from the
 * working-tree `fakeGit` above, which this function never calls): `diff --name-only <a> <b>` returns a fixed
 * changed-set per pair, and `merge-base <base> <headSha>` resolves to a fixed sha.
 */
describe('laneRelevantChangeSince (#4296) — keys marker validity to what changed, not the exact commit', () => {
  const RECORD_SHA = 'a'.repeat(40);
  const HEAD_SHA = 'b'.repeat(40);
  const MERGE_BASE = 'm'.repeat(40);

  /**
   * @param {{sinceRecord: string[], relevantAtHead: string[], relevantAtRecord?: string[]}} diffs
   *   `relevantAtRecord` defaults to `relevantAtHead` — the common case where the lane's own touch-set hasn't
   *   changed shape between record time and headSha (only the revert-scenario tests below need it to differ).
   */
  function fakeCommitGit({ sinceRecord, relevantAtHead, relevantAtRecord = relevantAtHead }) {
    return (rawArgs) => {
      // The since-record diff now carries `--no-renames`; normalise it so the positional matches below still key on shas.
      const args = rawArgs.filter((a) => a !== '--no-renames');
      if (args[0] === 'merge-base') return MERGE_BASE;
      if (args[0] === 'diff' && args[2] === RECORD_SHA && args[3] === HEAD_SHA) return sinceRecord.join('\n');
      if (args[0] === 'diff' && args[2] === MERGE_BASE && args[3] === HEAD_SHA) return relevantAtHead.join('\n');
      if (args[0] === 'diff' && args[2] === MERGE_BASE && args[3] === RECORD_SHA) return relevantAtRecord.join('\n');
      throw new Error(`unexpected git invocation in test: ${args.join(' ')}`);
    };
  }

  it('RED (the #4296 bug, reproduced): a no-op merge of `base` touching only an OUT-OF-SCOPE file must not be treated as an overlap', () => {
    // The item's own evidence shape: the lane's real diff (vs base) only ever touched `scripts/verify-lane.mjs`;
    // the merge that landed on top of the recorded green additionally changed `scripts/operations/ci-heal-pr-dispatch.mjs`
    // — a file the lane itself never touches, brought in wholesale from `base`. After the merge that file is
    // IDENTICAL to (the also-advanced) `base`, so it does not appear in the fresh base-diff at all.
    const overlap = laneRelevantChangeSince({
      recordSha: RECORD_SHA, headSha: HEAD_SHA,
      runGit: fakeCommitGit({
        sinceRecord: ['scripts/operations/ci-heal-pr-dispatch.mjs'],
        relevantAtHead: ['scripts/verify-lane.mjs'],
      }),
    });
    expect(overlap).toEqual([]); // no lane-relevant overlap — the marker still covers headSha
  });

  it('a genuinely overlapping merge — the changed-since-record file IS still lane-relevant — reports the overlap', () => {
    const overlap = laneRelevantChangeSince({
      recordSha: RECORD_SHA, headSha: HEAD_SHA,
      runGit: fakeCommitGit({
        sinceRecord: ['scripts/verify-lane.mjs', 'scripts/operations/ci-heal-pr-dispatch.mjs'],
        relevantAtHead: ['scripts/verify-lane.mjs'],
      }),
    });
    expect(overlap).toEqual(['scripts/verify-lane.mjs']);
  });

  it('recordSha === headSha short-circuits to no overlap without calling git at all', () => {
    const runGit = () => { throw new Error('must not be called'); };
    expect(laneRelevantChangeSince({ recordSha: HEAD_SHA, headSha: HEAD_SHA, runGit })).toEqual([]);
  });

  it('nothing changed since the record at all → empty overlap, merge-base never consulted', () => {
    let mergeBaseCalled = false;
    const runGit = (args) => {
      if (args[0] === 'merge-base' && args[1] === '--is-ancestor') return ''; // ancestry guard, not the relevance merge-base
      if (args[0] === 'merge-base') { mergeBaseCalled = true; return MERGE_BASE; }
      if (args[0] === 'diff') return '';
      throw new Error('unexpected');
    };
    expect(laneRelevantChangeSince({ recordSha: RECORD_SHA, headSha: HEAD_SHA, runGit })).toEqual([]);
    expect(mergeBaseCalled).toBe(false);
  });

  it('missing recordSha or headSha → null (unknown), never an empty-overlap free pass', () => {
    expect(laneRelevantChangeSince({ recordSha: null, headSha: HEAD_SHA, runGit: () => '' })).toBe(null);
    expect(laneRelevantChangeSince({ recordSha: RECORD_SHA, headSha: undefined, runGit: () => '' })).toBe(null);
  });

  it('#4296 (converge round 2, security juror) — a NON-hex recordSha or headSha (e.g. flag-shaped) is REFUSED before it ever reaches git as a positional revision, never passed through', () => {
    const runGit = () => { throw new Error('must not be called — validation must reject before any git invocation'); };
    expect(laneRelevantChangeSince({ recordSha: '--upload-pack=evil', headSha: HEAD_SHA, runGit })).toBe(null);
    expect(laneRelevantChangeSince({ recordSha: RECORD_SHA, headSha: '-x', runGit })).toBe(null);
    expect(laneRelevantChangeSince({ recordSha: 'not-a-sha-at-all', headSha: HEAD_SHA, runGit })).toBe(null);
  });

  it('every diff --name-only call separates revisions from pathspecs with a trailing `--`', () => {
    const seen = [];
    const runGit = (args) => {
      seen.push(args);
      if (args[0] === 'merge-base') return MERGE_BASE;
      return 'scripts/a.mjs';
    };
    laneRelevantChangeSince({ recordSha: RECORD_SHA, headSha: HEAD_SHA, runGit });
    for (const args of seen) {
      if (args[0] === 'diff') expect(args[args.length - 1]).toBe('--');
    }
  });

  it('an unresolvable merge-base (git cannot answer) → null, fail closed', () => {
    const overlap = laneRelevantChangeSince({
      recordSha: RECORD_SHA, headSha: HEAD_SHA,
      runGit: (args) => {
        if (args[0] === 'diff' && args[2] === RECORD_SHA) return 'scripts/a.mjs';
        if (args[0] === 'merge-base') return ''; // git could not find one
        throw new Error('unexpected');
      },
    });
    expect(overlap).toBe(null);
  });

  it('a git throw (e.g. recordSha unreachable/gc-ed) → null, fail closed', () => {
    const overlap = laneRelevantChangeSince({
      recordSha: RECORD_SHA, headSha: HEAD_SHA,
      runGit: () => { throw new Error('fatal: bad object'); },
    });
    expect(overlap).toBe(null);
  });

  it('pins BOTH merge-base calls to explicit shas — headSha AND recordSha, never the bare literal `HEAD`', () => {
    // `pinnedMergeBase` (test-selection.mjs, reused elsewhere in this file) always resolves against the literal
    // `HEAD` of the checkout; this function must never rely on that, since a caller may verify a `headSha` that
    // is not (or is no longer) this checkout's actual current HEAD (e.g. an explicit `--sha=`) — and, since the
    // union fix (converge round 1's red-team), it ALSO computes the lane's relevance as of `recordSha`, which is
    // never the checkout's HEAD either.
    const mergeBaseCalls = [];
    const runGit = (rawArgs) => {
      const args = rawArgs.filter((a) => a !== '--no-renames');
      if (args[0] === 'diff' && args[2] === RECORD_SHA && args[3] === HEAD_SHA) return 'scripts/a.mjs';
      if (args[0] === 'merge-base') { mergeBaseCalls.push(args); return MERGE_BASE; }
      if (args[0] === 'diff' && args[2] === MERGE_BASE) return '';
      throw new Error(`unexpected: ${args.join(' ')}`);
    };
    laneRelevantChangeSince({ recordSha: RECORD_SHA, headSha: HEAD_SHA, base: 'origin/main', runGit });
    expect(mergeBaseCalls).toContainEqual(['merge-base', 'origin/main', HEAD_SHA]);
    expect(mergeBaseCalls).toContainEqual(['merge-base', 'origin/main', RECORD_SHA]);
  });

  it('#4296 round-1-red-team FIX, reproduced: a lane REVERT of its own already-verified edit — headSha-only relevance would miss it', () => {
    // The blocker the red-team found: the lane edited `scripts/a.mjs` AND `scripts/b.mjs`, recorded green at
    // RECORD_SHA (both relevant then). A later commit reverts `scripts/a.mjs` back to `base`'s content while
    // keeping `scripts/b.mjs`'s edit — headSha's own relevance (diff vs base) no longer lists `a.mjs` at all,
    // even though `a.mjs` genuinely changed (reverted) between RECORD_SHA and headSha and that revert was never
    // itself verified.
    const overlap = laneRelevantChangeSince({
      recordSha: RECORD_SHA, headSha: HEAD_SHA,
      runGit: fakeCommitGit({
        sinceRecord: ['scripts/a.mjs'], // a.mjs is the only file that differs between record and head
        relevantAtHead: ['scripts/b.mjs'], // a.mjs reverted to base — no longer in the head-vs-base diff
        relevantAtRecord: ['scripts/a.mjs', 'scripts/b.mjs'], // …but it WAS relevant when the marker was recorded
      }),
    });
    expect(overlap).toEqual(['scripts/a.mjs']); // caught via relevantAtRecord — forces a re-verify
  });

  it('the ORIGINAL no-op-merge fix still holds under the union: a file never relevant at EITHER end stays excluded', () => {
    const overlap = laneRelevantChangeSince({
      recordSha: RECORD_SHA, headSha: HEAD_SHA,
      runGit: fakeCommitGit({
        sinceRecord: ['scripts/operations/ci-heal-pr-dispatch.mjs'],
        relevantAtHead: ['scripts/verify-lane.mjs'],
        relevantAtRecord: ['scripts/verify-lane.mjs'], // the lane never touched the upstream file at either end
      }),
    });
    expect(overlap).toEqual([]);
  });
});

/** A synthetic git runner for {@link computeWorkingTreeHash} (#4473): `merge-base` resolves to a fixed sha;
 *  `diff <sha> --` returns the tracked-diff PATCH TEXT (content, not just names); `ls-files --others
 *  --exclude-standard` the untracked file list; `hash-object -- <file>` each untracked file's own content hash
 *  (keyed off a simple in-memory map, standing in for the real git object hash). No real git process.
 *  `ls-files` answers NUL-separated, as the real `-z` form does. */
function fakeTreeGit({ mergeBase = 'deadbeef', trackedDiff = '', untracked = [], untrackedHashes = {} } = {}) {
  return (args) => {
    if (args[0] === 'merge-base') return mergeBase;
    if (args[0] === 'diff') return trackedDiff;
    if (args[0] === 'ls-files') return untracked.join('\0');
    if (args[0] === 'hash-object') {
      const file = args[args.length - 1];
      return untrackedHashes[file] ?? `hash-of-${file}`;
    }
    throw new Error(`unexpected git invocation in test: ${args.join(' ')}`);
  };
}

describe('computeWorkingTreeHash (#4473) — a content hash of the working tree against the pinned merge-base', () => {
  const regularFile = () => 0o100644;
  const treeHash = (opts, fileMode = regularFile) => computeWorkingTreeHash({ runGit: fakeTreeGit(opts), fileMode });

  it('is deterministic: the same tracked diff + untracked content hashes the same across two calls', () => {
    const opts = { trackedDiff: 'diff --git a/x b/x\n+hi\n', untracked: ['scratch.txt'] };
    expect(treeHash(opts)).toBe(treeHash(opts));
  });

  it('changes when the TRACKED diff changes (an edit to an already-tracked file)', () => {
    expect(treeHash({ trackedDiff: 'diff B\n' })).not.toBe(treeHash({ trackedDiff: 'diff A\n' }));
  });

  it('changes when an UNTRACKED file is added', () => {
    expect(treeHash({ untracked: ['new.txt'] })).not.toBe(treeHash({ untracked: [] }));
  });

  it('changes when an untracked file\'s own CONTENT changes (its hash-object result differs), same filename', () => {
    const before = treeHash({ untracked: ['scratch.txt'], untrackedHashes: { 'scratch.txt': 'aaa' } });
    const after = treeHash({ untracked: ['scratch.txt'], untrackedHashes: { 'scratch.txt': 'bbb' } });
    expect(after).not.toBe(before);
  });

  it('is insensitive to the ON-DISK ORDER `ls-files` happens to return untracked files in (sorted before hashing)', () => {
    expect(treeHash({ untracked: ['b.txt', 'a.txt'] })).toBe(treeHash({ untracked: ['a.txt', 'b.txt'] }));
  });

  // PR #2982 review — `hash-object` is content-only, so the execute bit / file type must enter the key separately.
  it('changes when an untracked file loses its EXECUTE bit (same content, same hash-object)', () => {
    const opts = { untracked: ['tool.sh'] };
    expect(treeHash(opts, () => 0o100644)).not.toBe(treeHash(opts, () => 0o100755));
    // only the OWNER loses x (group/other keep it) — the owner running the gate now gets EACCES
    expect(treeHash(opts, () => 0o100655)).not.toBe(treeHash(opts, () => 0o100755));
  });

  it('changes when an untracked path turns into a SYMLINK (same hash-object)', () => {
    const opts = { untracked: ['link'] };
    expect(treeHash(opts, () => 0o120777)).not.toBe(treeHash(opts, () => 0o100755));
  });

  it('returns null (fail closed) with an untracked file but no `fileMode` reader — never a mode-blind key', () => {
    expect(computeWorkingTreeHash({ runGit: fakeTreeGit({ untracked: ['tool.sh'] }) })).toBeNull();
    expect(computeWorkingTreeHash({ runGit: fakeTreeGit({ untracked: [] }) })).not.toBeNull();
  });

  it('passes a non-ASCII / newline-bearing untracked path to hash-object verbatim (NUL-split, never C-quoted)', () => {
    const seen = [];
    const git = fakeTreeGit({ untracked: ['café.txt', 'a\nb.txt'] });
    const spy = (args) => { if (args[0] === 'hash-object') seen.push(args[args.length - 1]); return git(args); };
    expect(computeWorkingTreeHash({ runGit: spy, fileMode: regularFile })).not.toBeNull();
    expect(seen.sort()).toEqual(['a\nb.txt', 'café.txt']);
  });

  it('returns null (unknown — fail closed) when there is no computable merge-base', () => {
    const git = () => { throw new Error('no upstream configured'); };
    expect(computeWorkingTreeHash({ runGit: git })).toBeNull();
  });
});

describe('verify-lane.mjs source wiring — the default gate actually calls resolveDefaultGate', () => {
  it('xpnhz4o — prints describeGate before running, and `run` mode records no marker', () => {
    const src = readFileSync(resolve(process.cwd(), 'scripts/verify-lane.mjs'), 'utf8');
    expect(src).toMatch(/process\.stderr\.write\(describeGate\(resolved\)/);
    expect(src).toMatch(/if \(MODE !== 'run'\) writeMarker\(\{ \.\.\.verifyStartBody/);
    expect(src).toMatch(/const preStart = MODE === 'run' \? null : readMarker\(\)/);
  });

  it('imports resolveDefaultGate from ./lib/verify-lane-gate.mjs and uses it to build the default GATE', () => {
    const src = readFileSync(resolve(process.cwd(), 'scripts/verify-lane.mjs'), 'utf8');
    expect(src).toMatch(/from ['"]\.\/lib\/verify-lane-gate\.mjs['"]/);
    expect(src).toMatch(/resolveDefaultGate\(/);
    // The literal bare default must be GONE — only the fallback constant inside verify-lane-gate.mjs keeps it.
    expect(src).not.toMatch(/const GATE = typeof flags\.gate === 'string' \? flags\.gate : 'npm run test:unit/);
  });

  it('#3919 — injects the target checkout\'s package.json script names into resolveDefaultGate', () => {
    const src = readFileSync(resolve(process.cwd(), 'scripts/verify-lane.mjs'), 'utf8');
    expect(src).toMatch(/join\(REPO, 'package\.json'\)/);
    expect(src).toMatch(/resolveDefaultGate\(\{[^}]*scripts: readCheckoutScripts\(\)/);
  });

  it('#4296 — both `check` paths (bare, and `--wait=`) feed laneRelevantChangeSinceForRecord into verifyGateDecision', () => {
    const src = readFileSync(resolve(process.cwd(), 'scripts/verify-lane.mjs'), 'utf8');
    expect(src).toMatch(/laneRelevantChangeSinceForRecord/);
    expect(src).toMatch(/from '\.\/lib\/verify-lane-gate\.mjs'/);
    // The bare `check` path — both calls go through the ONE shared guard+compute wrapper (converge round 1,
    // simplicity juror: the corrupt/missing-sha/exact-match precondition must live in exactly one place, never
    // copied per call site), and both name `base: 'origin/main'` EXPLICITLY (converge round 2, standards-
    // conformance juror — this file's own default gate already hardcodes that base; a caller-side default here
    // too would let the two silently disagree if either default ever changed alone).
    expect(src).toMatch(/laneRelevantChangeSince: laneRelevantChangeSinceForRecord\(\{ record: bareCheckRecord, headSha, base: 'origin\/main', runGit: git \}\)/);
    // The `--wait=` path threads a resolver callback through waitForVerifySettle, not a one-shot precomputed value
    // (the wait polls the marker fresh — see waitForVerifySettle's own doc for why the callback shape matters),
    // and the callback wraps the SAME shared wrapper, passing the FULL record (never just its sha).
    expect(src).toMatch(/resolveLaneRelevantChangeSince: \(record\) => laneRelevantChangeSinceForRecord\(\{ record, headSha, base: 'origin\/main', runGit: git \}\)/);
  });
});

// #4473 review finding 4 — a prior revision of this file had an additional source-text regex test here
// ('`request`/bare `verify` compute the working-tree hash and skip re-verifying on a cache hit') that matched
// verify-lane.mjs's exact expression text, including a whitespace window and the full start-write call. It was
// removed: it asserted nothing about BEHAVIOR that the real-git integration tests in
// scripts/__tests__/verify-lane.test.mjs (describe blocks tagged #4473) don't already cover end to end — cache
// hit on matching sha+treeHash+gate, cache MISS on a differing gate, cache MISS on a red record, and cache MISS
// with no computable origin/main ref — while being strictly MORE fragile than those: a harmless reformat or
// reordering of the cacheHit condition redded this regex with no behavior change at all.

describe('stableTreeHash (#4473, PR #2982 round-2 review) — record a tree hash only if the tree held still for the whole run', () => {
  it('returns the hash when every sample matches', () => {
    expect(stableTreeHash('a', 'a', 'a')).toBe('a');
  });
  it('returns null when any sample differs — including one that caught an edit later reverted by the next sample (A → B → A)', () => {
    expect(stableTreeHash('a', 'b', 'b')).toBeNull();
    expect(stableTreeHash('a', 'a', 'b')).toBeNull();
    expect(stableTreeHash('a', 'b', 'a')).toBeNull();
  });
  it('returns null when any sample is unknown, or there are no samples (fail closed)', () => {
    expect(stableTreeHash('a', null, 'a')).toBeNull();
    expect(stableTreeHash(null, null)).toBeNull();
    expect(stableTreeHash('a', undefined)).toBeNull();
    expect(stableTreeHash()).toBeNull();
  });
});

describe('fix-3311 selection replay', () => {
  it('selects all five observed shared helpers through graph inputs and reference discovery', () => {
    const helpers = [
      'scripts/conveyor/__tests__/sim/world.mjs',
      'scripts/lib/__tests__/fixtures/inherited-routing-policy.json',
      'scripts/lib/__tests__/inherited-routing-policy.mjs',
      'scripts/operations/__tests__/helpers/fake-claude-shim.mjs',
      'scripts/operations/__tests__/helpers/fake-claude.mjs',
    ];
    const ref = 'scripts/operations/__tests__/repair-routing-review-fixes.test.mjs';
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(helpers, {
      grepHits: { 'fake-claude.mjs': [ref] },
    }), env: TODAY });
    expect(decision.mode).toBe('shrink');
    expect(decision.targets).toEqual([...helpers, ref].sort());
    expect(command.split(' && ')[0]).toBe("npx vitest run 'scripts/operations/__tests__/repair-routing-review-fixes.test.mjs' --passWithNoTests");
    expect(command).not.toContain('npm run test:unit');
  });
  it('also bounds long path arguments below the target-count limit', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/' + 'a'.repeat(33000) + '.mjs']), env: TODAY });
    expect(decision.mode).toBe('blocked');
    expect(command).toBeNull();
  });
});

describe('selection-bound diagnostic evidence', () => {
  const gate = { command: null, decision: { mode: 'blocked', reasons: ['recorded diff requires an explicit gate'] } };
  it('unreadable prep identity stays refused with a named generic fallback', () => {
    const result = selectionRequiredResult({ sha: 'a'.repeat(40), gate, repo: '/unused', runGit: () => { throw new Error('timed out'); } });
    expect(result).toMatchObject({ ok: false, status: 'selection-required', exitCode: 3,
      reason: 'local-selection-bound', redCause: 'refused', hint: { reason: 'prep-identity-unavailable' } });
    expect(result.detail).toContain('supply --gate');
    expect(result.hint.argv).toBeUndefined();
  });
  it('oversized prep evidence names the manual explicit-gate fallback', () => {
    const root = mkdtempSync(join(tmpdir(), 'verify-prep-bound-'));
    try {
      writeFileSync(join(root, 'repos-create-prep-2026-11-26.md'), 'x'.repeat(128 * 1024 + 1));
      const result = selectionRequiredResult({ gate, repo: root, prepDir: root,
        runGit: args => args[0] === 'remote' ? 'https://github.com/plateauapp/plateau-app.git' : 'lane/repos-create' });
      expect(result.hint).toEqual({ reason: 'prep-limit' });
      expect(result.detail).toContain('supply --gate');
      expect(result.ok).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('bounds the actual prep read and refuses evidence that grows past MAX_PREP_BYTES after stat', () => {
    const root = mkdtempSync(join(tmpdir(), 'verify-prep-growth-'));
    const path = join(root, 'repos-create-prep-2026-11-26.md');
    const maxPrepBytes = 128 * 1024;
    try {
      writeFileSync(path, 'small enough to pass the initial stat');
      const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import fs from 'node:fs';
        import { syncBuiltinESMExports } from 'node:module';
        const { selectionRequiredResult } = await import(process.argv[1]);
        const [root, path, gateJson] = process.argv.slice(2);
        const realReadSync = fs.readSync;
        const reads = [];
        fs.readSync = (fd, buffer, offset, length, position) => {
          // This hook runs after fstat: grow the real open file before the real read.
          fs.writeFileSync(path, 'x'.repeat(128 * 1024 + 64));
          const bytesRead = realReadSync(fd, buffer, offset, length, position);
          reads.push({ bufferBytes: buffer.length, offset, length, position, bytesRead });
          return bytesRead;
        };
        syncBuiltinESMExports();
        const result = selectionRequiredResult({ gate: JSON.parse(gateJson), repo: root, prepDir: root,
          runGit: args => args[0] === 'remote' ? 'https://github.com/plateauapp/plateau-app.git' : 'lane/repos-create' });
        console.log(JSON.stringify({ reads, result }));
      `, pathToFileURL(resolve('scripts/lib/verify-lane-gate.mjs')).href, root, path, JSON.stringify(gate)],
      { encoding: 'utf8', timeout: 10000, maxBuffer: 64 * 1024 });
      expect(child.error).toBeUndefined();
      expect(child.status, child.stderr).toBe(0);
      const { reads, result } = JSON.parse(child.stdout);
      expect(reads).toEqual([{ bufferBytes: maxPrepBytes + 1, offset: 0,
        length: maxPrepBytes + 1, position: 0, bytesRead: maxPrepBytes + 1 }]);
      expect(result).toMatchObject({ ok: false, status: 'selection-required', exitCode: 3,
        hint: { reason: 'prep-limit' } });
      expect(result.hint.argv).toBeUndefined();
      expect(result.detail).toContain('supply --gate');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('missing unreadable symlink and malformed prep evidence never suggests a gate', () => {
    const root = mkdtempSync(join(tmpdir(), 'verify-prep-closed-'));
    const runGit = args => args[0] === 'remote' ? 'https://github.com/plateauapp/plateau-app.git' : 'lane/repos-create';
    const path = join(root, 'repos-create-prep-2026-11-26.md');
    try {
      for (const kind of ['missing', 'directory', 'symlink', 'malformed']) {
        if (kind === 'directory') mkdirSync(path);
        if (kind === 'symlink') symlinkSync(join(root, 'missing-target'), path);
        if (kind === 'malformed') writeFileSync(path, '# no acceptance or scope');
        const result = selectionRequiredResult({ gate, repo: root, prepDir: root, runGit });
        expect(result.hint.argv, kind).toBeUndefined();
        expect(result.hint.reason, kind).toBe({ missing: 'prep-missing', directory: 'prep-unreadable',
          symlink: 'prep-unreadable', malformed: 'prep-invalid' }[kind]);
        expect(result.detail, kind).toContain('supply --gate');
        expect(result.exitCode, kind).toBe(3);
        rmSync(path, { recursive: true, force: true });
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([
    { status: 0 }, { status: 3, stdout: '{bad json' }, { status: 3, signal: 'SIGTERM' },
    { status: 3, error: new Error('timeout') },
  ])('unknown or incomplete subprocess evidence cannot become a suggested gate: %j', raw => {
    expect(selectionRefusalFromOutput(raw)).toBeNull();
  });
  it('contradictory stdout and stderr verdicts cannot supply a suggestion', () => {
    const result = selectionRequiredResult({ gate, runGit: () => { throw new Error('no identity'); } });
    expect(selectionRefusalFromOutput({ status: 3, stdout: JSON.stringify(result),
      stderr: JSON.stringify({ ...result, sha: 'b'.repeat(40) }) })).toBeNull();
  });
});

describe('explicitGateRefusal — an agent-supplied gate must be an affected-test shape', () => {
  it.each([
    'npx vitest related scripts/a.test.mjs scripts/b.mjs --run',
    "npx vitest related 'scripts/a.test.mjs' 'scripts/b.mjs' --run --bail=1",
    'npx vitest run scripts/a.test.mjs',
    'vitest run',
    'npx vitest related scripts/a.mjs --run && npm run check:standards -- --local --files=scripts/a.mjs',
  ])('accepts %j', (gate) => expect(explicitGateRefusal(gate)).toBeNull());

  // The adversarial-review bypasses: each of these runs no real tests (or runs attacker-chosen code) yet records green.
  it.each([
    'npx vitest run --passWithNoTests zzz-nonexistent',
    'npx vitest related ghost.ts --run --passWithNoTests',
    'npx vitest run --config /tmp/evil.mjs x',
    'npx vitest run -c /tmp/evil.mjs x',
    'npx vitest run x --reporter=./evil.mjs',
    'npx vitest run x --root /tmp/elsewhere',
    'npx vitest run x --exclude "**/*"',
    'npx vitest run x -t zzznomatch',
    'npm run test:unit -- -t zzznomatch',
    'npm run test:unit:evil',
    'npm test -- --passWithNoTests',
  ])('refuses the silencing/redirecting form %j', (gate) => expect(explicitGateRefusal(gate)).not.toBeNull());

  it.each([
    ['', /empty/],
    ['true', /every `&&` segment/],
    ['exit 0', /every `&&` segment/],
    ['echo ok', /every `&&` segment/],
    ['npx vitest related scripts/a.mjs --run || true', /shell operator/],
    ['npx vitest related scripts/a.mjs --run; true', /shell operator/],
    ['npx vitest related scripts/a.mjs --run | cat', /shell operator/],
    ['npx vitest related scripts/a.mjs --run & true', /shell operator/],
    ['npx vitest related scripts/a.mjs --run > /dev/null', /shell operator/],
    ['npx vitest run $(echo x)', /shell operator/],
    ['npx vitest related scripts/a.mjs --run && true', /every `&&` segment/],
    ['npm run check:standards', /runs no tests/],
    ['npx vitest related --run', /names no target/],
    ['npx vitest related --run && npm run check:standards', /names no target/],
    ['npx vitest related --run --passWithNoTests && npm run check:standards', /not an allowed flag/],
  ])('refuses %j', (gate, why) => expect(explicitGateRefusal(gate)).toMatch(why));
});

it('exposes the gate halves without splitting shell-quoted changed paths', () => {
  const gate = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/a && b.test.mjs']), env: TODAY });
  expect(gate.testCommand).toContain("'scripts/a && b.test.mjs'");
  expect(gate.standardsCommand).toMatch(/^npm run check:standards/);
  expect(gate.command).toBe(`${gate.testCommand} && ${gate.standardsCommand}`);
});


describe('verify phase telemetry (#5141)', () => {
  const skipped = { vitest: { result: 'skipped' }, scan: { result: 'skipped' }, standards: { result: 'skipped' } };
  it('derives outcomes, file reasons, exit and signal fallbacks', () => {
    expect(buildPhaseOutcome({ kind: 'vitest' })).toEqual({ result: 'skipped' });
    expect(buildPhaseOutcome({ kind: 'vitest', exitCode: 0, failureDetails: { tests: [{ file: 'old-failure' }] } }))
      .toEqual({ result: 'pass' });
    expect(buildPhaseOutcome({ kind: 'scan', exitCode: 1, failureDetails: { tests: [{ file: 'scan.test.mjs' }] } }))
      .toEqual({ result: 'fail', reason: 'scan.test.mjs' });
    expect(buildPhaseOutcome({ kind: 'vitest', exitCode: 3 }))
      .toEqual({ result: 'fail', reason: 'exit 3', source: 'import-graph' });
    expect(buildPhaseOutcome({ kind: 'scan', exitCode: 0, signal: 'SIGTERM' }))
      .toEqual({ result: 'fail', reason: 'signal SIGTERM' });
    expect(buildPhaseOutcome({ kind: 'scan', exitCode: 1, failureDetails: { tests: [{ file: 'x'.repeat(250) }] } }).reason).toHaveLength(200);
  });
  it('attributes only literal-only failing files to literal discovery', () => {
    const decision = { relatedFiles: ['both.test.mjs'], referencedTests: ['literal.test.mjs', 'both.test.mjs'] };
    for (const [file, source] of [['literal.test.mjs', 'literal-reference'], ['both.test.mjs', 'import-graph'], ['other.test.mjs', 'import-graph']]) {
      expect(buildPhaseOutcome({ kind: 'vitest', exitCode: 1, decision, failureDetails: { tests: [{ file }, { file: 'ignored' }] } }))
        .toEqual({ result: 'fail', reason: file, source });
    }
  });
  it('extracts the first standards error, stripping ANSI and retaining a rule id when present', () => {
    expect(firstStandardsErrorId(' warning ignore\n\x1b[31m error\x1b[0m rule-42: broken\n error second: later')).toBe('rule-42');
    expect(firstStandardsErrorId(' error A message without a rule')).toBe('A message without a rule');
    expect(firstStandardsErrorId(' error ' + 'x'.repeat(250))).toHaveLength(200);
    expect(firstStandardsErrorId('0 error(s), 1 warning(s)')).toBeNull();
    for (const output of [null, { stdout: 'no errors', stderr: '' }]) {
      expect(buildPhaseOutcome({ kind: 'standards', exitCode: 2, output })).toEqual({ result: 'fail', reason: 'exit 2' });
    }
    expect(buildPhaseOutcome({ kind: 'standards', exitCode: 1, output: { stdout: '', stderr: ' error check-rule: broken' } }))
      .toEqual({ result: 'fail', reason: 'check-rule' });
    // Output over the capture cap is null: fall back to the collector's bounded tail.
    expect(buildPhaseOutcome({ kind: 'standards', exitCode: 1, output: null, failureDetails: { tests: [], summary: 'warn x\n error tail-rule: broken\n1 error(s)' } }))
      .toEqual({ result: 'fail', reason: 'tail-rule' });
  });
  it('counts discovery targets without counting graph overlap as literal', () => {
    expect(buildVerifyPhases({ decision: { relatedFiles: ['a', 'b'], referencedTests: ['b', 'c'] } }))
      .toMatchObject({ importGraphTargetCount: 2, literalReferenceTargetCount: 1 });
    expect(buildVerifyPhases({ decision: { relatedFiles: [], referencedTests: [] } }))
      .toMatchObject({ importGraphTargetCount: 0, literalReferenceTargetCount: 0 });
  });
  it('appends outcomes and discovery counts on one line', () => {
    const outcomes = { vitest: { result: 'fail', reason: 'scripts/__tests__/x.test.mjs', source: 'literal-reference' }, scan: { result: 'pass' }, standards: { result: 'skipped' } };
    const phases = buildVerifyPhases({ outcomes, decision: { relatedFiles: ['a'], referencedTests: ['b'] } });
    expect(phases.outcomes).toEqual(outcomes);
    expect(formatVerifyPhases(phases)).toBe('phaseMs vitest=fail(scripts/__tests__/x.test.mjs) scan=pass standards=skipped graph=1 literal=1 admission=gate');
  });
  it('rounds timings and derives counts from decision arrays', () => {
    expect(buildVerifyPhases({ admissionWaitMs: 12.4, vitestMs: 3400.6, scanMs: 800.2,
      standardsMs: 5200.5, gateMs: 9400.4, decision: { targets: ['a', 'b'], changedFiles: ['a'] } })).toEqual({
      admissionWaitMs: 12, vitestMs: 3401, scanMs: 800, standardsMs: 5201, gateMs: 9400,
      targetFileCount: 2, changedFileCount: 1, importGraphTargetCount: null, literalReferenceTargetCount: null, relatedMode: null, testTimeoutFactor: null, standardsPolicy: null, settingsSource: null, admissionMode: 'gate', admissionPhases: null, selection: null, outcomes: skipped,
    });
  });
  it('uses null for missing or non-finite timings and absent decisions', () => {
    expect(buildVerifyPhases({ admissionWaitMs: Infinity, vitestMs: NaN, scanMs: -Infinity,
      standardsMs: undefined })).toEqual({ admissionWaitMs: null, vitestMs: null, scanMs: null,
      standardsMs: null, gateMs: null, targetFileCount: null, changedFileCount: null,
      importGraphTargetCount: null, literalReferenceTargetCount: null, relatedMode: null, testTimeoutFactor: null, standardsPolicy: null, settingsSource: null, admissionMode: 'gate', admissionPhases: null, selection: null, outcomes: skipped });
    expect(buildVerifyPhases({})).toEqual(buildVerifyPhases({ admissionWaitMs: NaN }));
  });
  it('guards counts with Array.isArray and preserves empty counts and zero timings', () => {
    expect(buildVerifyPhases({ admissionWaitMs: 0, gateMs: 0,
      decision: { targets: { length: 4 }, changedFiles: 'abc' } })).toMatchObject({
      admissionWaitMs: 0, gateMs: 0, targetFileCount: null, changedFileCount: null,
    });
    expect(buildVerifyPhases({ decision: { targets: [], changedFiles: [] } })).toMatchObject({
      targetFileCount: 0, changedFileCount: 0,
    });
  });
  it('formats a single line and omits null values', () => {
    expect(formatVerifyPhases(buildVerifyPhases({ admissionWaitMs: 12, vitestMs: 3400, scanMs: 800,
      standardsMs: 5200, gateMs: 9400, decision: { targets: Array(7), changedFiles: Array(3) } })))
      .toBe('phaseMs admission=12 vitest=3400 scan=800 standards=5200 gate=9400 targets=7 changed=3 vitest=skipped scan=skipped standards=skipped admission=gate');
    expect(formatVerifyPhases(buildVerifyPhases({ admissionWaitMs: 0, gateMs: 4 })))
      .toBe('phaseMs admission=0 gate=4 vitest=skipped scan=skipped standards=skipped admission=gate');
  });
});

describe('WE_VERIFY_RELATED', () => {
  it.each([undefined, '', 'all', 'invalid', 'import-only'])('normalizes %s', (value) => {
    expect(verifyRelatedMode({ WE_VERIFY_RELATED: value }, null)).toBe(value === 'import-only' ? 'import-only' : 'all');
  });
  it.each(['all', 'import-only'])('selects %s targets and reports the mode', (mode) => {
    const calls = [];
    const git = fakeGit(['scripts/verify-lane.mjs'], {
      grepHits: { 'verify-lane.mjs': ['scripts/__tests__/verify-lane.test.mjs'] },
    });
    const { decision, command } = resolveDefaultGate({ fileConfig: null,
      env: mode === 'all' ? {} : { WE_VERIFY_RELATED: mode },
      runGit: (args) => { calls.push(args); return git(args); },
    });
    expect(decision.relatedMode).toBe(mode);
    expect(decision.referencedTests).toEqual(mode === 'all' ? ['scripts/__tests__/verify-lane.test.mjs'] : []);
    expect(decision.targets).toEqual([...decision.relatedFiles, ...decision.referencedTests].sort());
    expect(calls.some(args => args[0] === 'grep')).toBe(mode === 'all');
    expect(command).toContain(" && npm run check:standards -- --local --files='scripts/verify-lane.mjs'");
    const phases = buildVerifyPhases({ decision });
    expect(phases.relatedMode).toBe(mode);
    expect(formatVerifyPhases(phases)).toContain('related=' + mode);
  });
});

describe('WE_VERIFY_TEST_TIMEOUT_FACTOR (local-only scaled vitest timeouts)', () => {
  it('defaults to 3, accepts >= 1, falls back to 3 on junk', () => {
    expect(verifyTestTimeoutFactor({})).toBe(3);
    expect(verifyTestTimeoutFactor({ WE_VERIFY_TEST_TIMEOUT_FACTOR: '1' })).toBe(1);
    expect(verifyTestTimeoutFactor({ WE_VERIFY_TEST_TIMEOUT_FACTOR: '2.5' })).toBe(2.5);
    for (const bad of ['0', '-2', 'x', '0.5']) expect(verifyTestTimeoutFactor({ WE_VERIFY_TEST_TIMEOUT_FACTOR: bad })).toBe(3);
  });
  it('factor 1 adds no flags; factor 3 scales test and hook timeouts', () => {
    expect(scaledTimeoutFlags(1)).toBe('');
    expect(scaledTimeoutFlags(3)).toBe(' --testTimeout=15000 --hookTimeout=30000');
  });
  it('the default local gate scales the related and scan halves, never check:standards, and records the factor', () => {
    const { command, decision } = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/verify-lane.mjs']), env: {}, fileExists: () => true });
    for (const seg of command.split(' && ').filter((c) => /vitest (related|run)/.test(c))) expect(seg).toMatch(/--testTimeout=15000 --hookTimeout=30000$/);
    expect(command).toMatch(/&& npm run check:standards -- --local --files='scripts\/verify-lane\.mjs'$/);
    expect(decision.testTimeoutFactor).toBe(3);
    expect(buildVerifyPhases({ decision }).testTimeoutFactor).toBe(3);
    expect(formatVerifyPhases(buildVerifyPhases({ decision }))).toContain('timeoutFactor=3');
  });
});

describe('#verify-standards-auto', () => {
  it.each([undefined, '', 'unknown', 'always', 'auto', 'ci-only'])('normalizes policy %s', value => {
    expect(verifyStandardsPolicy({ WE_VERIFY_STANDARDS: value })).toBe(['always', 'auto', 'ci-only'].includes(value) ? value : 'auto');
  });
  it('defaults without an environment', () => expect(verifyStandardsPolicy()).toBe('auto'));
  it('freezes the relevant prefixes', () => {
    expect(Object.isFrozen(STANDARDS_AUTO_PREFIXES)).toBe(true);
    expect(STANDARDS_AUTO_PREFIXES).toEqual(['backlog/', 'docs/', 'config/', 'agent-memory-src/', 'skills-src/', '.claude/', '.github/', 'src/', 'blocks/', 'research/', 'site/']);
  });
  it.each(['backlog/a.md', 'docs/a.md', 'skills-src/a.md', '.claude/a.md', 'README.md', 'package.json', 'package-lock.json',
    'config/a.json', 'agent-memory-src/a.md', '.github/a.yml', 'src/a.ts', 'blocks/a.ts', 'research/a.md', 'site/a.njk'])('runs auto for %s', path => {
    expect(standardsRelevantPath(path)).toBe(true);
    expect(decideStandardsHalf({ policy: 'auto', changedFiles: [path] })).toEqual({
      policy: 'auto', run: true, scoped: !path.startsWith('backlog/'), reason: 'auto: standards-relevant path ' + path,
    });
  });
  it('skips code only and CI-owned standards with exact reasons', () => {
    expect(standardsRelevantPath('scripts/foo.mjs')).toBe(false);
    expect(standardsRelevantPath('scripts/readme.md')).toBe(false);
    expect(decideStandardsHalf({ policy: 'auto', changedFiles: ['scripts/foo.mjs'] })).toEqual({
      policy: 'auto', run: false, scoped: false, reason: 'skipped (auto: code-only diff)',
    });
    expect(decideStandardsHalf({ policy: 'ci-only', changedFiles: ['backlog/a.md'] })).toEqual({
      policy: 'ci-only', run: false, scoped: false, reason: 'skipped (ci-only: CI runs check:standards)',
    });
  });
  it.each([null, []])('fails safe for unknown auto diff %j', changedFiles => {
    expect(decideStandardsHalf({ policy: 'auto', changedFiles })).toEqual({
      policy: 'auto', run: true, scoped: false, reason: 'auto: diff unknown — run kept',
    });
  });
  it.each(['always', 'auto', 'ci-only'])('keeps policy core unscoped under %s', policy => {
    expect(decideStandardsHalf({ policy, changedFiles: ['scripts/lib/review-escalation.mjs'] })).toEqual({
      policy, run: true, scoped: false, reason: 'gate-self/policy-core path — unscoped run kept',
    });
  });
  it('preserves always scoping and reasons', () => {
    expect(decideStandardsHalf({ policy: 'always', changedFiles: ['scripts/foo.mjs'] })).toEqual({
      policy: 'always', run: true, scoped: true, reason: 'always',
    });
    expect(decideStandardsHalf({ policy: 'always', changedFiles: null }).reason)
      .toBe('always; unscoped: backlog/ or gate-self/policy-core path or unknown diff');
  });
  it('omits the standards command and describes the skip', () => {
    const resolved = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['scripts/foo.mjs']), env: { ...TODAY, WE_VERIFY_STANDARDS: 'auto' } });
    expect(resolved.command).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
    expect(resolved.standardsCommand).toBeNull();
    expect(resolved.gateReasons).toContain('skipped (auto: code-only diff)');
    expect(describeGate(resolved)).toContain('  check:standards: skipped (auto: code-only diff)');
    expect(composeGate({ vitestCmd: 'test', checkStandardsCmd: null, scripts: ['test:unit'] }).gateReasons).toEqual([]);
    const blocked = resolveDefaultGate({ fileConfig: null, runGit: fakeGit(['package.json']), env: { WE_VERIFY_STANDARDS: 'auto' } });
    expect(blocked.decision.standards).toMatchObject({ policy: 'auto', run: true });
  });
  it('records the skip without replacing an existing outcome', () => {
    const decision = { standards: decideStandardsHalf({ policy: 'auto', changedFiles: ['scripts/foo.mjs'] }) };
    const phases = buildVerifyPhases({ decision });
    expect(phases.standardsPolicy).toBe('auto');
    expect(phases.outcomes.standards).toEqual({ result: 'skipped', reason: 'skipped (auto: code-only diff)' });
    expect(formatVerifyPhases(phases)).toContain('standardsPolicy=auto');
    expect(buildVerifyPhases({ decision, outcomes: { standards: { result: 'pass' } } }).outcomes.standards.result).toBe('pass');
  });
});

describe('#verify-phase-admission', () => {
  it.each([undefined, '', '1', 'false', '0'])('enables unless exactly zero: %s', value => {
    expect(verifyPhaseAdmissionEnabled({ WE_VERIFY_PHASE_ADMISSION: value })).toBe(value !== '0');
  });
  it.each([[undefined, 5], ['', 5], ['invalid', 5], ['-1', 5], ['1.5', 5], ['0', 0], ['10', 10]])('normalizes target bound %s', (value, expected) => {
    expect(verifyFastTargets({ WE_VERIFY_FAST_TARGETS: value })).toBe(expected);
  });
  it.each([
    ['vitest', 3, false, {}, 'files', 'fast'],
    ['vitest', 6, false, {}, 'other', 'slow'],
    ['vitest', 6, false, { WE_VERIFY_FAST_TARGETS: '10' }, 'files', 'fast'],
    ['scan', 6, false, {}, 'files', 'fast'],
    ['standards', 3, true, {}, 'standards', 'fast'],
    ['standards', 3, false, {}, 'other', 'slow'],
  ])('routes %s (%s targets, scoped=%s)', (phase, count, standardsScoped, env, kind, lane) => {
    expect(phaseAdmissionKind({ phase, decision: { targets: Array(count) }, standardsScoped, env })).toEqual({ kind, lane });
  });
  it('records phase admissions and sums waits', () => {
    const admissions = {
      vitest: { kind: 'files', lane: 'fast', waitedMs: 7, slot: 1, timedOut: false },
      scan: { kind: 'files', lane: 'fast', waitedMs: 9, slot: 1, timedOut: false },
      standards: { kind: 'other', lane: 'slow', waitedMs: 11, slot: null, timedOut: true },
    };
    const phases = buildVerifyPhases({ admission: { mode: 'phase', phases: admissions }, admissionWaitMs: 999 });
    expect(phases).toMatchObject({ admissionMode: 'phase', admissionPhases: admissions, admissionWaitMs: 27 });
    expect(formatVerifyPhases(phases)).toContain('admission=phase');
    expect(formatVerifyPhases(phases)).toContain('vitestWait=7(fast)');
    expect(buildVerifyPhases({ admissionWaitMs: 8 })).toMatchObject({ admissionMode: 'gate', admissionPhases: null, admissionWaitMs: 8 });
  });
});

// #5128 — graph reads and tracked-file discovery stay injected; no real repository graph.
describe('#5128 — bounded related-test selection', () => {
  function boundedGate(maxTests = 3, withReader = true) {
    const files = { 'scripts/hub.mjs': '', 'scripts/mid.mjs': "import './hub.mjs'",
      'scripts/direct.test.mjs': "import './hub.mjs'" };
    for (let i = 0; i < 6; i++) files[`scripts/deep${i}.test.mjs`] = "import './mid.mjs'";
    const git = fakeGit(['scripts/hub.mjs']);
    return resolveDefaultGate({ env: TODAY, fileConfig: { relatedMaxTests: maxTests, relatedDepth: 2 },
      runGit: args => args[0] === 'ls-files' && args.includes('--cached') ? Object.keys(files).join('\n') : git(args),
      ...(withReader ? { readRepoFile: path => files[path] } : {}),
    });
  }

  it('runs direct tests explicitly while preserving admission targets', () => {
    const gate = boundedGate();
    expect(gate.testCommand).toBe("npx vitest run 'scripts/direct.test.mjs' --passWithNoTests");
    expect(gate.decision.selection.status).toBe('selection-truncated');
    expect(gate.decision.targets).toEqual(['scripts/hub.mjs']);
    expect(describeGate(gate)).toContain('selection-truncated');
  });

  it('recognizes a requester with the limit disabled as the default gate, not a whole-gate fallback', () => {
    const files = { 'scripts/hub.mjs': '', 'scripts/mid.mjs': "import './hub.mjs'", 'scripts/direct.test.mjs': "import './hub.mjs'" };
    for (let i = 0; i < 6; i++) files[`scripts/deep${i}.test.mjs`] = "import './mid.mjs'";
    const git = fakeGit(['scripts/hub.mjs']);
    const readRepoFile = (path) => files[path];
    const resolveUnder = (env) => resolveDefaultGate({ env, fileConfig: { relatedMaxTests: 3, relatedDepth: 2 }, readRepoFile,
      runGit: args => args[0] === 'ls-files' && args.includes('--cached') ? Object.keys(files).join('\n') : git(args) });
    const resolved = resolveUnder(TODAY);
    expect(resolved.testCommand).toMatch(/^npx vitest run /);
    const stamped = resolveUnder({ ...TODAY, WE_VERIFY_RELATED_MAX_TESTS: '0' }).command;
    expect(stamped.split(' && ')[0]).toBe("npx vitest run 'scripts/deep0.test.mjs' 'scripts/deep1.test.mjs' 'scripts/deep2.test.mjs' 'scripts/deep3.test.mjs' 'scripts/deep4.test.mjs' 'scripts/deep5.test.mjs' 'scripts/direct.test.mjs' --passWithNoTests");
    const plan = matchRequestedDefaultGate({ gate: stamped, env: TODAY, resolved, resolveUnder });
    expect(plan?.testCommand).toBe(stamped.split(' && ')[0]);
    expect(plan.decision.selection).toMatchObject({ status: 'complete', selectedTestCount: 7, maxTests: 40 });
  });

  it('uses capped-fallback when git or the graph throws', () => {
    const git = fakeGit(['scripts/hub.mjs']);
    for (const [label, runGit, readRepoFile] of [
      ['ls-files throws', args => { if (args[0] === 'ls-files' && args.includes('--cached')) throw new Error('git broke'); return git(args); }, () => ''],
      ['every graph read throws', args => args[0] === 'ls-files' && args.includes('--cached') ? 'scripts/hub.mjs' : git(args),
        () => { throw new TypeError('boom'); }],
    ]) {
      const gate = resolveDefaultGate({ env: TODAY, fileConfig: { relatedMaxTests: 1, relatedDepth: 2 }, runGit, readRepoFile });
      expect(gate.testCommand, label).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
      expect(gate.decision.selection, label).toMatchObject({ status: 'capped-fallback', tests: [] });
    }
  });

  it('uses capped-fallback when the bounded list is longer than one command line can carry', () => {
    const files = { 'scripts/hub.mjs': '' };
    // The selected list itself must exceed 32 KB after applying the test-count cap.
    for (let i = 0; i < 4; i++) files[`scripts/${'x'.repeat(9000)}${i}.test.mjs`] = "import './hub.mjs'";
    const git = fakeGit(['scripts/hub.mjs']);
    const gate = resolveDefaultGate({ env: TODAY, fileConfig: { relatedMaxTests: 4, relatedDepth: 2 },
      runGit: args => args[0] === 'ls-files' && args.includes('--cached') ? Object.keys(files).join('\n') : git(args),
      readRepoFile: path => files[path] });
    const tests = [0, 1, 2].map(i => `scripts/${'x'.repeat(9000)}${i}.test.mjs`);
    expect(gate.testCommand).toBe(`npx vitest run ${tests.map(t => `'${t}'`).join(' ')} --passWithNoTests`);
    expect(gate.decision.selection).toMatchObject({ status: 'capped-fallback', tests });
    expect(gate.decision.selection.reason).toContain('list unusable');
  });

  it('runs the sorted explicit list under the limit', () => {
    const gate = boundedGate(50);
    expect(gate.testCommand).toBe("npx vitest run 'scripts/deep0.test.mjs' 'scripts/deep1.test.mjs' 'scripts/deep2.test.mjs' 'scripts/deep3.test.mjs' 'scripts/deep4.test.mjs' 'scripts/deep5.test.mjs' 'scripts/direct.test.mjs' --passWithNoTests");
    expect(gate.decision.selection.status).toBe('complete');
  });

  it('uses capped-fallback without a reader', () => {
    const gate = boundedGate(3, false);
    expect(gate.testCommand).toBe("echo 'verify-lane: no selected or named test suites; CI owns exhaustive verification'");
    expect(gate.decision.selection).toMatchObject({ status: 'capped-fallback', tests: [] });
  });

  it('emits selection counts in structured and formatted phase telemetry', () => {
    const phases = buildVerifyPhases({ decision: boundedGate().decision });
    expect(phases.selection).toMatchObject({ status: 'selection-truncated', fullTestCount: 7,
      selectedTestCount: 1, droppedCount: 6 });
    expect(formatVerifyPhases(phases)).toContain('selection=selection-truncated(1/7)');
  });

  it('wires the repository reader and retries both related and explicit test commands', () => {
    const source = readFileSync(resolve('scripts/verify-lane.mjs'), 'utf8');
    expect(source).toMatch(/const readRepoFile\s*=\s*\(p\)\s*=>\s*readFileSync\(join\(REPO, p\), 'utf8'\)/);
    const calls = [...source.matchAll(/resolveDefaultGate\(\{([^;]+?)\}\)/g)];
    expect(calls.length).toBeGreaterThan(0);
    for (const [, args] of calls) expect(args).toMatch(/\breadRepoFile\b/);
    const pattern = source.match(/const SELECTED_TEST_COMMAND = \/(.+)\//);
    expect(pattern).not.toBeNull();
    const selectedTestCommand = new RegExp(pattern[1]);
    for (const mode of ['related', 'run']) expect(selectedTestCommand.test(`npx vitest ${mode} 'x.test.mjs'`)).toBe(true);
    expect(selectedTestCommand.test('npm run test:unit')).toBe(false);
    expect(source).toMatch(/const retryableGate = isSelectedTestCommand\(resolvedGate\?\.testCommand \?\? ''\)/);
  });
});

describe('alwaysRunPlan (item 99)', () => {
  const declared = ['a/guard.test.mjs', 'b/contract.test.mjs', 'c/missing.test.mjs'];
  it('runs every declared file that exists in ONE vitest command, independent of any selection', () => {
    const plan = alwaysRunPlan({ declared, fileExists: (f) => !f.startsWith('c/'), testTimeoutFactor: 3 });
    expect(plan.files).toEqual(['a/guard.test.mjs', 'b/contract.test.mjs']);
    expect(plan.skipped).toEqual(['c/missing.test.mjs']);
    expect(plan.command).toMatch(/^npx vitest run 'a\/guard\.test\.mjs' 'b\/contract\.test\.mjs' --testTimeout=/);
    // No --passWithNoTests: a guard the vitest config excludes must fail loudly, not "pass" having run zero tests.
    expect(plan.command).not.toContain('--passWithNoTests');
  });
  it('skips files a scan command already runs, and yields no command for an empty set', () => {
    const plan = alwaysRunPlan({ declared, fileExists: () => true, scanCommands: ["npx vitest run 'a/guard.test.mjs'"] });
    expect(plan.files).toEqual(['b/contract.test.mjs', 'c/missing.test.mjs']);
    expect(alwaysRunPlan({ declared: [], fileExists: () => true }).command).toBeNull();
  });
  it('never lets a declared entry become a vitest option, even if validation was bypassed', () => {
    const plan = alwaysRunPlan({ declared: ['-u', '--bail', 'ok.test.mjs'], fileExists: () => true });
    expect(plan.files).toEqual(['ok.test.mjs']);
    expect(plan.skipped).toEqual(['-u', '--bail']);
    expect(plan.command).toMatch(/^npx vitest run 'ok\.test\.mjs'/);
    expect(plan.command).not.toMatch(/'-/);
  });
  it('treats ./x.test.mjs and x.test.mjs as one entry', () => {
    expect(alwaysRunPlan({ declared: ['x.test.mjs', './x.test.mjs'], fileExists: () => true }).files).toEqual(['x.test.mjs']);
  });
  it('is recorded in the phase telemetry, and `ran` is empty unless the guard actually executed', () => {
    const ranPhases = buildVerifyPhases({ decision: {}, alwaysRun: { files: ['a'], skipped: ['b'], executed: true, ms: 1234.4, result: 'passed' } });
    expect(ranPhases.alwaysRun).toEqual({ planned: ['a'], ran: ['a'], executed: true, missing: [], skipped: ['b'], ms: 1234, result: 'passed' });
    const notRun = buildVerifyPhases({ decision: {}, alwaysRun: { files: ['a'], skipped: [] } });
    expect(notRun.alwaysRun).toEqual({ planned: ['a'], ran: [], executed: false, missing: [], skipped: [], ms: null, result: null });
    expect(formatVerifyPhases(notRun)).toContain('alwaysRun=not-run');
    expect(formatVerifyPhases(ranPhases)).toContain('alwaysRun=1files/1234ms');
    expect(buildVerifyPhases({ decision: {} }).alwaysRun).toBeUndefined();
  });
  it("adds vitest's JSON report (default reporter kept) only when a report file is given", () => {
    const plan = alwaysRunPlan({ declared: ['a.test.mjs'], fileExists: () => true, reportFile: "/r/it's/report.json" });
    expect(plan.command).toContain("--reporter=default --reporter=json --outputFile.json='/r/it'\\''s/report.json'");
    expect(alwaysRunPlan({ declared: ['a.test.mjs'], fileExists: () => true }).command).not.toContain('--reporter');
  });
  it('records the vitest-executed inventory as `ran` and the unexecuted guards as `missing`', () => {
    const phases = buildVerifyPhases({ decision: {}, alwaysRun: { files: ['a', 'b'], ran: ['a'], missing: ['b'], executed: true, ms: 5, result: 'failed' } });
    expect(phases.alwaysRun).toMatchObject({ planned: ['a', 'b'], ran: ['a'], missing: ['b'], executed: true, result: 'failed' });
  });
  it("the guard has its own outcome key, shown only when it ran, so a scanner's `scan` outcome is never replaced", () => {
    const outcomes = { scan: { result: 'fail', reason: 'scan.test.mjs' }, guard: { result: 'pass' } };
    const phases = buildVerifyPhases({ decision: {}, outcomes });
    expect(phases.outcomes.scan).toEqual({ result: 'fail', reason: 'scan.test.mjs' });
    expect(phases.outcomes.guard).toEqual({ result: 'pass' });
    expect(buildVerifyPhases({ decision: {} }).outcomes.guard).toBeUndefined();
  });
});

describe('alwaysRunInventory (item 99): a guard counts as run only if vitest executed it', () => {
  const cwd = '/repo';
  // Vitest 1.x JSON reporter shape: file status alone is not assertion-execution evidence.
  const report = (...names) => JSON.stringify({ testResults: names.map(name => ({ name, status: 'passed', assertionResults: [{ status: 'passed' }] })) });
  it('a verify report entry with zero assertions is missing execution and fails the guard', () => {
    const reportText = JSON.stringify({ testResults: [{ name: '/repo/a.test.mjs', status: 'passed', assertionResults: [] }] });
    expect(alwaysRunInventory({ reportText, files: ['a.test.mjs'], cwd }))
      .toEqual({ executed: [], missing: ['a.test.mjs'], reason: 'ok' });
  });
  it.each([
    ['omitted', {}],
    ['null', { assertionResults: null }],
    ['string', { assertionResults: 'passed' }],
    ['object', { assertionResults: { status: 'passed' } }],
    ['null assertion', { assertionResults: [null] }],
    ['missing status', { assertionResults: [{}] }],
    ['unknown status', { assertionResults: [{ status: 'running' }] }],
    ['skipped', { assertionResults: [{ status: 'skipped' }] }],
    ['pending', { assertionResults: [{ status: 'pending' }] }],
    ['todo', { assertionResults: [{ status: 'todo' }] }],
    ['passed plus malformed', { assertionResults: [{ status: 'passed' }, null] }],
    ['passed plus unknown', { assertionResults: [{ status: 'passed' }, { status: 'running' }] }],
  ])('an invalid or unexecuted assertion inventory (%s) cannot certify a guard', (_, entry) => {
    const reportText = JSON.stringify({ testResults: [{ name: '/repo/a.test.mjs', status: 'passed', ...entry }] });
    expect(alwaysRunInventory({ reportText, files: ['a.test.mjs'], cwd }))
      .toEqual({ executed: [], missing: ['a.test.mjs'], reason: 'ok' });
  });
  it.each(['passed', 'failed'])('a supported %s assertion proves execution independently of the file status', status => {
    const reportText = JSON.stringify({ testResults: [{ name: '/repo/a.test.mjs', status, assertionResults: [{ status }] }] });
    expect(alwaysRunInventory({ reportText, files: ['a.test.mjs'], cwd }))
      .toEqual({ executed: ['a.test.mjs'], missing: [], reason: 'ok' });
  });
  it('one included + one excluded guard: the excluded one is reported missing even though the run exited 0', () => {
    expect(alwaysRunInventory({ reportText: report('/repo/a/guard.test.mjs'), files: ['a/guard.test.mjs', 'b/excluded.test.mjs'], cwd }))
      .toEqual({ executed: ['a/guard.test.mjs'], missing: ['b/excluded.test.mjs'], reason: 'ok' });
  });
  it('every guard executed: nothing missing', () => {
    expect(alwaysRunInventory({ reportText: report('/repo/a.test.mjs', '/repo/b.test.mjs'), files: ['a.test.mjs', './b.test.mjs'], cwd }).missing).toEqual([]);
  });
  it("a red guard is still executed (the run's own exit code carries the failure)", () => {
    const reportText = JSON.stringify({ testResults: [{ name: '/repo/a.test.mjs', status: 'failed', assertionResults: [{ status: 'failed' }] }] });
    expect(alwaysRunInventory({ reportText, files: ['a.test.mjs'], cwd }).missing).toEqual([]);
  });
  it.each([undefined, null, '', 'not json', '{}', '{"testResults":"x"}', '[]'])('an absent or unreadable report (%j) proves nothing: every guard is missing', (reportText) => {
    expect(alwaysRunInventory({ reportText, files: ['a.test.mjs', 'b.test.mjs'], cwd }))
      .toEqual({ executed: [], missing: ['a.test.mjs', 'b.test.mjs'], reason: 'inventory-unavailable' });
  });
  it('a guard whose every assertion was skipped / todo ran nothing and counts as missing', () => {
    const entry = (name, ...statuses) => ({ name, status: 'passed', assertionResults: statuses.map(status => ({ status })) });
    const reportText = JSON.stringify({ testResults: [entry('/repo/skipped.test.mjs', 'skipped', 'todo'), entry('/repo/real.test.mjs', 'skipped', 'passed')] });
    expect(alwaysRunInventory({ reportText, files: ['skipped.test.mjs', 'real.test.mjs'], cwd }))
      .toEqual({ executed: ['real.test.mjs'], missing: ['skipped.test.mjs'], reason: 'ok' });
  });
  it('a report entry for a differently-located file does not count for a similarly named guard', () => {
    expect(alwaysRunInventory({ reportText: report('/repo/x/a.test.mjs'), files: ['a.test.mjs'], cwd }).missing).toEqual(['a.test.mjs']);
  });
});

describe('skipLocalForCardOnly — card-only diffs skip the local gate (CI keeps its full check:standards)', () => {
  const on = { skipLocalForCardOnly: true };
  /** git fake that, unlike fakeGit, also accepts CI's `--no-renames` listing. */
  const gitFor = (files, { untracked = [] } = {}) => (args) => {
    if (args[0] === 'merge-base') return 'deadbeef';
    if (args[0] === 'diff' && args.includes('--diff-filter=D')) return '';
    if (args[0] === 'diff') return files.join('\n');
    if (args[0] === 'ls-files') return untracked.join('\n');
    throw new Error(`unexpected git invocation: ${args.join(' ')}`);
  };
  it('a card-only diff resolves to the skip gate when the knob is on', () => {
    const r = resolveDefaultGate({ runGit: gitFor(['backlog/a.md', 'backlog/b.md']), env: {}, fileConfig: on });
    expect(r.command).toBe(CARD_ONLY_SKIP_GATE);
    expect(r.decision.mode).toBe('card-only-skip');
    expect(describeGate(r)).toContain('card-only');
  });
  it('the knob off keeps the normal gate for the same diff', () => {
    const r = resolveDefaultGate({ runGit: gitFor(['backlog/a.md']), env: {}, fileConfig: { skipLocalForCardOnly: false } });
    expect(r.decision.mode).not.toBe('card-only-skip');
    expect(r.command).toContain('check:standards');
  });
  it('allowCardOnlySkip: false (verify-lane `run` mode) resolves the real gate even with the knob on', () => {
    const r = resolveDefaultGate({ runGit: gitFor(['backlog/a.md']), env: {}, fileConfig: on, allowCardOnlySkip: false });
    expect(r.decision.mode).not.toBe('card-only-skip');
    expect(r.command).not.toBe(CARD_ONLY_SKIP_GATE);
    expect(r.command).toContain('check:standards');
  });
  it('the env override WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY=0 turns it off', () => {
    const r = resolveDefaultGate({ runGit: gitFor(['backlog/a.md']), env: { WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY: '0' }, fileConfig: on });
    expect(r.decision.mode).not.toBe('card-only-skip');
  });
  it('any non-card path, an empty diff or an unreadable diff is never skipped (fail closed)', () => {
    for (const files of [['backlog/a.md', 'scripts/x.mjs'], ['backlog/a.md', 'docs/x.md'], []]) {
      expect(localDiffIsCardOnly({ runGit: gitFor(files) })).toBe(false);
    }
    expect(localDiffIsCardOnly({ runGit: () => { throw new Error('no git'); } })).toBe(false);
  });
  it('lists with --no-renames exactly as CI does, so a rename out of backlog/ is never hidden', () => {
    const seen = [];
    localDiffIsCardOnly({ runGit: (a) => { seen.push(a); return a[0] === 'merge-base' ? 'deadbeef' : ''; } });
    expect(seen).toContainEqual(['diff', '--name-only', '--no-renames', 'deadbeef']);
  });
  it('an untracked non-litter file breaks card-only; lane litter does not', () => {
    expect(localDiffIsCardOnly({ runGit: gitFor(['backlog/a.md'], { untracked: ['scripts/new.mjs'] }) })).toBe(false);
    expect(localDiffIsCardOnly({ runGit: gitFor(['backlog/a.md'], { untracked: [LANE_RELEASE_LITTER_ALLOWLIST[0]] }) })).toBe(true);
  });
});

describe('explicit-list sharding', () => {
  it.each([
    ["node '/checkout A/scripts/lib/verify-shard-run.mjs' --shards=2 -- npx vitest run 'a.test.mjs'", true],
    ["node '/checkout A/scripts/lib/verify-shard-run.mjs' --shards=3 -- npx vitest run 'a.test.mjs'", false],
    ["node '/checkout A/scripts/lib/verify-shard-run.mjs' --shards=2 -- npx vitest run 'b.test.mjs'", false],
    ["node '/checkout A/scripts/lib/verify-shard-run.mjs' --shards=2 -- npx vitest run 'a.test.mjs' && true", false],
    ["node '/checkout A/other/verify-shard-run.mjs' --shards=2 -- npx vitest run 'a.test.mjs'", false],
    ["node 'relative/scripts/lib/verify-shard-run.mjs' --shards=2 -- npx vitest run 'a.test.mjs'", false],
    ["node '<checkout>/scripts/lib/verify-shard-run.mjs' --shards=2 -- npx vitest run 'a.test.mjs'", false],
  ])('normalizes only the absolute wrapper prefix: %s', (gate, matches) => {
    const command = "node '/checkout B/scripts/lib/verify-shard-run.mjs' --shards=2 -- npx vitest run 'a.test.mjs'";
    const resolved = { command, testCommand: command, decision: { changedFiles: ['scripts/hub.mjs'], relatedMode: 'all', testTimeoutFactor: 1 } };
    expect(matchRequestedDefaultGate({ gate, env: TODAY, resolved, resolveUnder: () => resolved, variants: false })).toBe(matches ? resolved : null);
  });

  it.each(['checkout B', "checkout B's"])("recognizes a stamp from checkout A in executing %s and executes a failing always-run guard", executingName => {
    const root = mkdtempSync(join(tmpdir(), 'verify-cross-checkout-'));
    try {
      const checkoutA = join(root, "checkout A's", 'scripts/lib');
      const checkoutB = join(root, executingName);
      const copiedPaths = ['scripts/verify-lane.mjs', 'scripts/lib/verify-lane-gate.mjs', 'scripts/lib/verify-remote-routing.mjs'];
      mkdirSync(join(checkoutB, 'scripts/lib'), { recursive: true });
      // Run the real entry and both path-sensitive modules from B. Keep other dependencies
      // at their original locations; preserve the dynamic admission-module lookup too.
      symlinkSync(resolve('scripts/readiness'), join(checkoutB, 'scripts/readiness'), 'dir');
      for (const path of copiedPaths) {
        const originalUrl = pathToFileURL(resolve(path));
        const copied = readFileSync(originalUrl, 'utf8').replace(/(from\s+|import\s+)'(\.\.?\/[^']+)'/g,
          (_, prefix, specifier) => {
            const dependency = new URL(specifier, originalUrl);
            const local = copiedPaths.find(p => pathToFileURL(resolve(p)).href === dependency.href);
            return prefix + JSON.stringify(local ? pathToFileURL(join(checkoutB, local)).href : dependency.href);
          });
        writeFileSync(join(checkoutB, path), copied);
      }
      const repo = join(root, 'target');
      for (const directory of [checkoutA, repo, join(repo, 'scripts'), join(root, 'bin'), join(root, 'state')]) mkdirSync(directory, { recursive: true });
      // Load the real resolver at another absolute root, keeping its dependencies unchanged.
      const moduleUrl = pathToFileURL(resolve('scripts/lib/verify-lane-gate.mjs'));
      const source = readFileSync(moduleUrl, 'utf8').replace(/from '(\.\.?\/[^']+)'/g,
        (_, specifier) => `from '${new URL(specifier, moduleUrl).href}'`);
      const copy = join(checkoutA, 'verify-lane-gate.mjs');
      writeFileSync(copy, source);
      const files = { 'scripts/hub.mjs': '', 'scripts/mid.mjs': "import './hub.mjs'", 'scripts/deep.test.mjs': "import './mid.mjs'", 'guard.test.mjs': '// guard' };
      for (let i = 0; i < 24; i++) files[`scripts/direct${i}.test.mjs`] = "import './hub.mjs'";
      for (const [file, content] of Object.entries(files)) writeFileSync(join(repo, file), content);
      const env = { ...process.env, WE_BUILD_FINAL_GATE: 'related', WE_BUILD_FINAL_GATE_STANDARDS: 'selected',
        WE_VERIFY_SELECTION: 'pr', WE_VERIFY_RELATED: 'all', WE_VERIFY_RELATED_MAX_TESTS: '24', WE_VERIFY_RELATED_DEPTH: '2',
        WE_VERIFY_TEST_TIMEOUT_FACTOR: '1', WE_VERIFY_STANDARDS: 'ci-only', WE_VERIFY_REVERT_RED: 'off',
        WE_VERIFY_SHARD_MIN_TESTS: '24', WE_VERIFY_SHARD_SIZE: '12', WE_VERIFY_SHARD_PARALLEL: '3',
        WE_VERIFY_PHASE_TIMEOUT_MS: '10000', WE_VERIFY_ALWAYS_RUN_TESTS: 'guard.test.mjs', WE_VERIFY_PHASE_ADMISSION: '1',
        WE_TOOLS_ROOT: '', PATH: `${join(root, 'bin')}:${process.env.PATH}`, TMPDIR: root, LANE_POOL_ROOT: join(root, 'pool') };
      const git = fakeGit(['scripts/hub.mjs']);
      const options = { env, fileConfig: null, scripts: ['test:unit'], readRepoFile: p => files[p],
        runGit: args => args[0] === 'ls-files' && args.includes('--cached') ? Object.keys(files).join('\n') : git(args) };
      // Native Node preserves import.meta.url at A; Vite's module loader cannot load this temporary copy.
      const stamp = spawnSync(process.execPath, ['--input-type=module', '-e', `
import { resolveDefaultGate } from ${JSON.stringify(pathToFileURL(copy).href)};
const files = ${JSON.stringify(files)};
const runGit = args => {
  if (args[0] === 'merge-base') return 'deadbeef';
  if (args[0] === 'diff') return args.includes('--diff-filter=D') ? '' : 'scripts/hub.mjs';
  if (args[0] === 'ls-files') return args.includes('--cached') ? Object.keys(files).join('\\n') : '';
  throw Error('no grep matches');
};
process.stdout.write(JSON.stringify(resolveDefaultGate({ env: process.env, fileConfig: null, scripts: ['test:unit'], readRepoFile: p => files[p], runGit })));`],
        { env, encoding: 'utf8', timeout: 10000 });
      expect(stamp.status, stamp.stderr).toBe(0);
      const stamped = JSON.parse(stamp.stdout);
      const resolveUnder = env => resolveDefaultGate({ ...options, env });
      const resolved = resolveUnder(env);
      expect(stamped.command).not.toBe(resolved.command);
      const resolvedGate = matchRequestedDefaultGate({ gate: stamped.command, env, resolved, resolveUnder });
      expect.soft(resolvedGate).toBeTruthy();
      expect.soft(resolvedGate?.testCommand).toBe(resolved.testCommand);

      // Stub git reads and command execution only. No real repository or .git writes are needed.
      const executable = (name, body) => writeFileSync(join(root, 'bin', name), `#!${process.execPath}\n${body}`, { mode: 0o755 });
      const quote = s => `'${s.replaceAll("'", "'\\''")}'`;
      writeFileSync(join(root, 'bin/git'), `#!/bin/sh
case " $* " in
  *' rev-parse '*) case " $* " in
    *' --absolute-git-dir '*) printf '%s' ${quote(join(root, 'state'))};;
    *) printf '%s' ${quote('a'.repeat(40))};; esac;;
  *' merge-base '*) printf deadbeef;;
  *' diff '*) case " $* " in
    *' --diff-filter=D '*) :;;
    *' --name-only '*) printf scripts/hub.mjs;;
    *) printf 'changed hub';; esac;;
  *' ls-files '*) case " $* " in
    *' --cached '*) printf '%s' ${quote(Object.keys(files).join('\n'))};; esac;;
  *' status '*) printf ' M scripts/hub.mjs';;
  *) exit 1;;
esac`, { mode: 0o755 });
      const calls = join(root, 'calls.jsonl');
      const logCall = `const fs = require('node:fs'); const args = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n');`;
      executable('node', `${logCall}\nprocess.exit(0);`);
      executable('npx', `${logCall}
const report = args.find(a => a.startsWith('--outputFile.json='));
if (report) fs.writeFileSync(report.slice('--outputFile.json='.length), JSON.stringify({ testResults: [{ name: ${JSON.stringify(join(repo, 'guard.test.mjs'))}, status: 'failed', assertionResults: [{ status: 'failed' }] }] }));
process.exit(1);`);
      writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { 'test:unit': 'vitest run' } }));
      const preferences = join(root, 'preferences.json');
      writeFileSync(preferences, JSON.stringify({ heavyAdmission: { cap: 1, fastSlots: 1, remote: { enabled: false } } }));
      env.WE_PLATFORM_PREFERENCES = preferences;
      const child = spawnSync(process.execPath, [join(checkoutB, 'scripts/verify-lane.mjs'), `--repo=${repo}`, `--gate=${stamped.command}`, '--run-id=cross-checkout', '--json'],
        { env, encoding: 'utf8', timeout: 60000 });
      expect(child.error, child.stderr).toBeUndefined();
      const result = JSON.parse(child.stdout.trim().split('\n').at(-1));
      expect.soft(child.status, child.stderr).toBe(2);
      // Phase admission proves the dispatcher's resolvedGate and retryableGate were both set.
      expect.soft(result.phases?.admissionMode).toBe('phase');
      expect.soft(result.phases?.alwaysRun).toMatchObject({ executed: true, result: 'failed', planned: ['guard.test.mjs'] });
      const commands = readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse);
      expect.soft(commands[0][0]).toBe(join(checkoutB, 'scripts/lib/verify-shard-run.mjs'));
      expect(commands.some(args => args.includes('guard.test.mjs'))).toBe(true);

      // #66: checkout A's sharded gate that B cannot match must still announce and record the whole-gate fallback,
      // even though its wrapper root is not B's own.
      const unmatched = stamped.command.replace(/--parallel=\d+/, '--parallel=1');
      expect(unmatched).not.toBe(stamped.command);
      const fallback = spawnSync(process.execPath, [join(checkoutB, 'scripts/verify-lane.mjs'), `--repo=${repo}`, `--gate=${unmatched}`, '--run-id=cross-checkout-unmatched', '--json'],
        { env, encoding: 'utf8', timeout: 60000 });
      expect(fallback.error, fallback.stderr).toBeUndefined();
      expect(fallback.stderr).toContain('⚠ verify-lane: whole-gate admission');
      const fallbackResult = JSON.parse(fallback.stdout.trim().split('\n').at(-1));
      expect(fallbackResult.phases?.admissionMode).toBe('gate');
      expect(fallbackResult.phases?.admissionFallback).toMatch(/not this checkout's default selection/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 90000);

  function gate(count, settings = {}) {
    const files = { 'scripts/hub.mjs': '', 'scripts/mid.mjs': "import './hub.mjs'" };
    for (let i = 0; i < count; i++) files[`scripts/direct${i}.test.mjs`] = "import './hub.mjs'";
    files['scripts/deep.test.mjs'] = "import './mid.mjs'";
    const git = fakeGit(['scripts/hub.mjs']);
    return resolveDefaultGate({ env: TODAY, fileConfig: { relatedMaxTests: count, relatedDepth: 2, phaseTimeoutMs: 10000, ...settings }, readRepoFile: p => files[p],
      runGit: args => args[0] === 'ls-files' && args.includes('--cached') ? Object.keys(files).join('\n') : git(args) });
  }
  it('wraps at threshold, with 75 files producing seven shards and a 90% budget', () => {
    const result = gate(75);
    expect(result.testCommand).toMatch(/^node '[^']*\/scripts\/lib\/verify-shard-run\.mjs' --shards=7 --parallel=3 --budget-ms=9000 -- npx vitest run /);
    expect(result.decision.selection.shards).toEqual({ count: 7, size: 12, parallel: 3 });
    expect(describeGate(result)).toContain('7 shards');
    expect(gate(24).testCommand).toContain('--shards=2');
  });
  it('below threshold and disabled commands are byte-identical', () => {
    expect(gate(23).testCommand).toBe(gate(23, { shardMinTests: 0 }).testCommand);
    expect(gate(75, { shardMinTests: 0 }).testCommand).toMatch(/^npx vitest run /);
  });
});


describe('R913 selected gates', () => {
  it.each(['npx vitest related x --run', "echo 'no remaining targets'"])(
    'composeGate with only test preserves %s without npm test', vitestCmd => {
      const gate = composeGate({ vitestCmd, checkStandardsCmd: null, scripts: ['test'] });
      expect(gate.command).toBe(vitestCmd);
      expect(gate.command).not.toContain('npm test');
      expect(gate.gateReasons.join(' ')).toContain('related');
    });
  it.each(['npm run test:unit', 'npm test', 'npm run test:unit && npm run check:standards'])(
    'refuses whole-suite explicit gate %s', gate => {
      expect(explicitGateRefusal(gate)).toContain('vitest related|run <targets>');
    });
  it('accepts an explicit related gate', () => {
    expect(explicitGateRefusal('npx vitest related x --run')).toBeNull();
  });
});

// PR #6769 send-back (R895/R907): a `test`-only sibling checkout (plateau-app) now gets the related vitest command
// instead of `npm test`. Remote routing must not rewrite it to WE's in-tree admission wrapper unless the TARGET
// checkout really has `scripts/readiness/heavy-admission.mjs` — otherwise node fails before any test runs.
describe('related gate routing in a sibling checkout without the WE admission wrapper', () => {
  const WRAPPER = 'scripts/readiness/heavy-admission.mjs';
  const related = "npx vitest related 'src/a.ts' --run --passWithNoTests";
  const truncated = "npx vitest run 'src/a.test.ts' --passWithNoTests";
  function checkout({ wrapper }) {
    const dir = mkdtempSync(join(tmpdir(), 'vlg-sibling-'));
    if (wrapper) {
      mkdirSync(join(dir, 'scripts/readiness'), { recursive: true });
      writeFileSync(join(dir, WRAPPER), '// stand-in for the WE admission wrapper\n');
    }
    return dir;
  }

  it('runs the unwrapped related command locally when the checkout has no wrapper, and it executes', () => {
    const dir = checkout({ wrapper: false });
    try {
      const { testCommand } = composeGate({ vitestCmd: related, checkStandardsCmd: null, scripts: ['test'] });
      const plan = phaseAdmissionPlan({ command: testCommand, cwd: dir, decision: { remote: true } });
      expect(plan).toEqual({ command: related, takeLocalSlot: true, setHeld: true });
      expect(localPhaseReason(testCommand, { cwd: dir })).toBe('no-checkout-admission-wrapper');
      // Execute the planned command with a stand-in `npx` on PATH: it must reach the test runner, not die on a missing script.
      const bin = join(dir, 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'npx'), '#!/bin/sh\necho "$@" > "$PWD/npx-args"\n', { mode: 0o755 });
      const run = spawnSync('sh', ['-c', plan.command], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
      expect(run.stderr).not.toMatch(/Cannot find module|heavy-admission/);
      expect(run.status).toBe(0);
      expect(readFileSync(join(dir, 'npx-args'), 'utf8').trim()).toBe('vitest related src/a.ts --run --passWithNoTests');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('keeps every vitest rewrite local without the wrapper: truncated `vitest run`, env prefix, chains', () => {
    const dir = checkout({ wrapper: false });
    try {
      for (const command of [truncated, `TZ=UTC ${related}`, `${truncated} && ${related}`,
        `${related} && npm run check:standards -- --local --files=src/a.ts`]) {
        expect(phaseAdmissionPlan({ command, cwd: dir, decision: { remote: true } })).toEqual({ command, takeLocalSlot: true, setHeld: true });
        expect(localPhaseReason(command, { cwd: dir })).toBe('no-checkout-admission-wrapper');
      }
      // A package script is the checkout's own: its pass-through needs no WE file, so it is unchanged.
      expect(phaseAdmissionPlan({ command: 'npm run check:standards', cwd: dir, decision: { remote: true } }))
        .toEqual({ command: 'npm run check:standards', takeLocalSlot: false, setHeld: false });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('fails closed to local when the wrapper probe throws', () => {
    const fileExists = () => { throw new Error('EACCES'); };
    expect(phaseAdmissionPlan({ command: related, cwd: '/nonexistent', decision: { remote: true }, fileExists }))
      .toEqual({ command: related, takeLocalSlot: true, setHeld: true });
  });

  it('keeps the related command wrapped when the checkout has the wrapper', () => {
    const dir = checkout({ wrapper: true });
    try {
      const { testCommand } = composeGate({ vitestCmd: related, checkStandardsCmd: null, scripts: ['test'] });
      expect(phaseAdmissionPlan({ command: testCommand, cwd: dir, decision: { remote: true } }))
        .toEqual({ command: `node ${WRAPPER} run -- ${related}`, takeLocalSlot: false, setHeld: false });
      // No package.json proves no self-wrapped `test:unit`: the truncated run goes through the wrapper directly (PR #6772).
      expect(phaseAdmissionPlan({ command: truncated, cwd: dir, decision: { remote: true } }))
        .toEqual({ command: `node ${WRAPPER} run -- ${truncated}`, takeLocalSlot: false, setHeld: false });
      expect(localPhaseReason(testCommand, { cwd: dir })).toBe('vitest-related-local-only');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // PR #6772 red team: a checkout with the wrapper but no self-wrapped `test:unit` (plateau-app: `test` only) had its
  // truncated `vitest run` rewritten to `npm run test:unit`, which died on "Missing script" before any test ran.
  const direct = `node ${WRAPPER} run -- ${truncated}`;
  const viaScript = "npm run test:unit -- 'src/a.test.ts' --passWithNoTests";
  it.each([
    { name: 'test script only', pkg: { scripts: { test: 'vitest run' } }, expected: direct },
    { name: 'test:unit not self-wrapped', pkg: { scripts: { 'test:unit': 'vitest run' } }, expected: direct },
    { name: 'test:unit names the wrapper but not first', pkg: { scripts: { 'test:unit': 'echo node scripts/readiness/heavy-admission.mjs run -- x && vitest run' } }, expected: direct },
    { name: 'test:unit wraps another runner', pkg: { scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- jest' } }, expected: direct },
    { name: 'test:unit wraps watch-mode vitest', pkg: { scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest' } }, expected: direct },
    { name: 'test:unit wraps vitest run with its own config', pkg: { scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest run --config x.ts' } }, expected: direct },
    { name: 'oversized package.json', pkg: JSON.stringify({ scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest run' }, pad: 'x'.repeat(70000) }), expected: direct },
    { name: 'scripts not an object', pkg: { scripts: 'vitest' }, expected: direct },
    { name: 'malformed package.json', pkg: '{ not json', expected: direct },
    { name: 'self-wrapped test:unit', pkg: { scripts: { 'test:unit': 'node scripts/readiness/heavy-admission.mjs run -- vitest run' } }, expected: viaScript },
  ])('names `npm run test:unit` only when the checkout\'s own script wraps itself: $name', ({ pkg, expected }) => {
    const dir = checkout({ wrapper: true });
    try {
      writeFileSync(join(dir, 'package.json'), typeof pkg === 'string' ? pkg : JSON.stringify(pkg));
      expect(phaseAdmissionPlan({ command: truncated, cwd: dir, decision: { remote: true } }))
        .toEqual({ command: expected, takeLocalSlot: false, setHeld: false });
      // An env prefix and a chain keep the same choice per segment.
      expect(phaseAdmissionPlan({ command: `TZ=UTC ${truncated} && ${related}`, cwd: dir, decision: { remote: true } }).command)
        .toBe(`TZ=UTC ${expected} && node ${WRAPPER} run -- ${related}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('fails closed to the direct wrapper when the package.json read throws', () => {
    const readPackageJson = () => { throw new Error('EACCES'); };
    expect(phaseAdmissionPlan({ command: truncated, cwd: '/nonexistent', decision: { remote: true }, fileExists: () => true, readPackageJson }))
      .toEqual({ command: direct, takeLocalSlot: false, setHeld: false });
  });

  it('never reads package.json for a local decision or a related-only command', () => {
    let reads = 0;
    const readPackageJson = () => { reads += 1; return '{}'; };
    phaseAdmissionPlan({ command: truncated, cwd: '/x', decision: { remote: false }, fileExists: () => true, readPackageJson });
    phaseAdmissionPlan({ command: related, cwd: '/x', decision: { remote: true }, fileExists: () => true, readPackageJson });
    expect(reads).toBe(0);
  });

  it('the planned command in a test-only checkout reaches the runner, not a missing npm script', () => {
    const dir = checkout({ wrapper: true });
    try {
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
      writeFileSync(join(dir, WRAPPER), "import { writeFileSync } from 'node:fs';\nwriteFileSync('wrapper-args', process.argv.slice(2).join(' '));\n");
      const plan = phaseAdmissionPlan({ command: truncated, cwd: dir, decision: { remote: true } });
      const run = spawnSync('sh', ['-c', plan.command], { cwd: dir, encoding: 'utf8' });
      expect(run.stderr).not.toMatch(/Missing script/);
      expect(run.status).toBe(0);
      expect(readFileSync(join(dir, 'wrapper-args'), 'utf8')).toBe('run -- npx vitest run src/a.test.ts --passWithNoTests');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
