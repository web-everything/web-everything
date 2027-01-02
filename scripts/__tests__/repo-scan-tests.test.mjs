/**
 * @file scripts/__tests__/repo-scan-tests.test.mjs
 * @description #3887 — verify's `vitest related` selection never picks a repo-SCANNING test (it reads files from
 *   disk and imports nothing), so a new file with a hard-coded repo slug passed local verify and failed CI. This
 *   pins: the selection (scoped to the changed files, full only where unscopable), the guard that a new scanning
 *   test cannot be added without being marked, and the #3887 regression itself, end to end through the real test.
 */
import { describe, expect, it as vitestIt } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFERRED_SCAN_TESTS, REPO_SCAN_TESTS, SCAN_FILES_ENV, SCAN_ROOT_ENV, SCAN_TEST_TAG,
  scanCommands, scanRoot, scanScope, scopedScanFiles, selectScanTests, WHOLE_REPO_TESTS,
} from '../lib/repo-scan-tests.mjs';
import { listUnitTestFiles } from '../ci/shard-assign.mjs';
import { resolveDefaultGate } from '../lib/verify-lane-gate.mjs';
import { makeGitOverlay } from '../lib/hermetic-git-overlay.mjs';

// Keep the registered callbacks as source evidence without reading the host checkout.
const registryCallbacks = new Map();
const it = Object.assign((name, callback, ...rest) => {
  registryCallbacks.set(name, callback);
  return vitestIt(name, callback, ...rest);
}, vitestIt);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MULTI = 'scripts/__tests__/multi-repo-checks.test.mjs';

describe('selectScanTests', () => {
  it('registers the audit nonconvergence scanner with its scoped in-file tag', () => {
    const test = 'scripts/operations/__tests__/audit-nonconvergence.test.mjs';
    const entry = REPO_SCAN_TESTS.find(e => e.test === test);
    expect(entry?.scope).toBe('files');
    expect(readFileSync(join(root, test), 'utf8')).toContain(`${SCAN_TEST_TAG} scope=files`);
    expect(selectScanTests({ changedFiles: ['scripts/operations/new-consumer.mjs'] }).scoped).toContain(entry);
    expect(selectScanTests({ changedFiles: [test] }).widened).toContain(entry);
    expect(selectScanTests({ changedFiles: ['docs/readme.md'] }).scoped).not.toContain(entry);
  });
  it('selects scoped push boundaries for scripts and widens for rule or allowlist edits', () => {
    const test = 'scripts/__tests__/push-gate-boundary.test.mjs';
    for (const ext of ['mjs', 'js', 'cjs', 'ts', 'mts', 'cts']) {
      expect(selectScanTests({ changedFiles: [`scripts/new.${ext}`] }).scoped.map(e => e.test)).toContain(test);
    }
    for (const path of ['scripts/push-gate-allowlist.json', 'scripts/lib/push-gate-lint.mjs', test]) {
      expect(selectScanTests({ changedFiles: [path] }).widened.map(e => e.test)).toContain(test);
    }
    expect(selectScanTests({ changedFiles: ['scripts/__tests__/other.test.mjs'] }).scoped.map(e => e.test)).not.toContain(test);
  });
  it('selects the testing notes scan for doc callers, guide targets, topics and rule inputs', () => {
    const test = 'scripts/__tests__/testing-notes-advisory.test.mjs';
    const entry = REPO_SCAN_TESTS.find(e => e.test === test);
    expect(entry).toBeDefined();
    for (const path of ['AGENTS.md', 'docs/agent/testing.md', 'docs/agent/new-caller.md',
      'docs/agent/testing/new-topic.md', 'docs/agent/testing/README.md', 'scripts/check-standards.mjs', ...entry.inputs]) {
      expect(selectScanTests({ changedFiles: [path] }).full.map(e => e.test), path).toContain(test);
    }
    for (const path of ['docs/readme.md', 'docs/agent/other/nested.md', 'backlog/1-x.md', 'scripts/lib/unrelated.mjs']) {
      expect(selectScanTests({ changedFiles: [path] }).full.map(e => e.test), path).not.toContain(test);
    }
    expect(selectScanTests({ changedFiles: ['docs/agent/testing/removed-topic.md'], fileExists: () => false }).full).toEqual([]);
  });

  it('selects the agent launch structure test for any new .mjs launch site under scripts or skills-src', () => {
    const test = 'scripts/__tests__/agent-launch-structure.test.mjs';
    for (const path of ['scripts/conveyor/x.mjs', 'scripts/lib/agent-launch.mjs', 'skills-src/conveyor/y.mjs', 'scripts/new.mjs']) {
      expect(selectScanTests({ changedFiles: [path] }).full.map(e => e.test), path).toContain(test);
    }
    for (const path of ['scripts/__tests__/x.test.mjs', 'docs/x.mjs', 'scripts/x.md']) {
      expect(selectScanTests({ changedFiles: [path] }).full.map(e => e.test), path).not.toContain(test);
    }
  });

  it('scopes capability admission scans to production sources and widens when the rule changes', () => {
    const test = 'scripts/__tests__/capability-dispatch-only.test.mjs';
    const entry = REPO_SCAN_TESTS.find(e => e.test === test);
    for (const path of ['scripts/conveyor/new.mjs', 'scripts/operations/new.ts', 'skills-src/conveyor/new.js', 'scripts/merge-ai-prs.mjs']) {
      const selected = selectScanTests({ changedFiles: [path] });
      expect(selected.scoped).toContain(entry);
      expect(selected.scopedFiles).toContain(path);
    }
    for (const path of ['scripts/lib/new.mjs', 'scripts/conveyor/__tests__/new.test.mjs', 'scripts/operations/new.spec.ts', 'docs/new.md']) {
      expect(selectScanTests({ changedFiles: [path] }).scoped).not.toContain(entry);
    }
    expect(selectScanTests({ changedFiles: [test] }).widened).toContain(entry);
  });
  it.each(['mjs', 'cjs', 'js', 'mts', 'cts', 'ts', 'sh', 'bash', 'py'])('ruling-label reference guard covers new production .%s scripts', ext => {
    const { full } = selectScanTests({ changedFiles: [`scripts/new-writer.${ext}`] });
    expect(full.map(e => e.test)).toContain('scripts/conveyor/__tests__/pr-label-mirror.test.mjs');
  });
  it('a change to a workflow of the locked page build selects its scanner', () => {
    for (const path of ['.github/workflows/deploy.yml', '.github/workflows/update-visual-baselines.yml', '.nvmrc']) {
      expect(selectScanTests({ changedFiles: [path] }).full.map(e => e.test))
        .toContain('scripts/ci/__tests__/locked-build.test.mjs');
    }
  });

  it('a changed file inside a scanner reach selects it, scoped to that file', () => {
    const { scoped, full, scopedFiles } = selectScanTests({ changedFiles: ['scripts/lib/new-thing.mjs'] });
    expect(scoped.map((e) => e.test)).toContain(MULTI);
    expect(scopedFiles).toEqual(['scripts/lib/new-thing.mjs']);
    // The way-in list, ownership, sole-writer, account-reader, review-policy, and sandbox-list guards derive whole-tree facts.
    expect(full.map((e) => [e.test, e.scope])).toEqual([
      ['scripts/lib/__tests__/could-let-somebody-in.test.mjs', 'full'],
      ['scripts/__tests__/codex-start-guard-variables.test.mjs', 'full'],
      ['scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs', 'full'],
      ['scripts/__tests__/agent-launch-structure.test.mjs', 'full'],
      ['scripts/lib/__tests__/constellation-ownership.test.mjs', 'full'],
      ['scripts/conveyor/__tests__/pr-label-mirror.test.mjs', 'full'],
      ['scripts/lib/__tests__/account-reader-sites.test.mjs', 'full'],
      ['scripts/lib/__tests__/review-policy.conformance.test.mjs', 'full'],
      ['scripts/lib/__tests__/permission-change.test.mjs', 'full'],
      ['scripts/lib/__tests__/front-matter.test.mjs', 'full'],
    ]);
  });

  it('unrelated docs and backlog changes select only the full ownership scan; no diff selects nothing', () => {
    expect(selectScanTests({ changedFiles: ['docs/readme.md', 'backlog/1-x.md'] })).toEqual({
      scoped: [],
      full: [REPO_SCAN_TESTS.find((e) => e.test === 'scripts/lib/__tests__/constellation-ownership.test.mjs')],
      widened: [],
      scopedFiles: [],
    });
    expect(scanCommands({ changedFiles: null })).toEqual([]);
  });

  it('a change to a scanner\'s own rule/data runs it FULL, never scoped', () => {
    const { scoped, widened } = selectScanTests({ changedFiles: ['scripts/lib/we-only-checks.json'] });
    expect(widened.map((e) => e.test)).toContain(MULTI);
    expect(scoped.map((e) => e.test)).not.toContain(MULTI);
    expect(scanCommands({ changedFiles: ['scripts/lib/we-only-checks.json'] }).at(-1)).toBe(`npx vitest run '${MULTI}'`);
  });

  it('emits ONE command carrying the changed list (scoped + by-design-full scanners share a vitest startup)', () => {
    const cmds = scanCommands({ changedFiles: ['scripts/lib/a.mjs', 'docs/x.md'] });
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toContain(`${SCAN_FILES_ENV}='["scripts/lib/a.mjs"]' npx vitest run`);
    expect(cmds[0]).toContain('review-policy.conformance');
  });
});

describe('scan scope helpers', () => {
  it('unset means scan everything; set narrows; malformed fails loudly', () => {
    expect(scanScope({})).toBeNull();
    expect(scopedScanFiles(['a', 'b'], {})).toEqual(['a', 'b']);
    expect(scopedScanFiles(['a', 'b'], { [SCAN_FILES_ENV]: '["b"]' })).toEqual(['b']);
    expect(() => scanScope({ [SCAN_FILES_ENV]: '{"a":1}' })).toThrow();
    expect(() => scanScope({ [SCAN_FILES_ENV]: 'a,b' })).toThrow();
  });
});

describe('the verify gate wires the scanners in', () => {
  const git = (changed) => (args) => {
    if (args[0] === 'merge-base') return 'mb\n';
    if (args[0] === 'diff') return args.includes('--diff-filter=D') ? '' : changed.join('\n');
    if (args[0] === 'ls-files') return '';
    if (args[0] === 'grep') return '';
    return '';
  };
  it('a new source adds scoped scans; docs-only runs the full ownership inventory', () => {
    // pin the policy: the shipped default is `auto`, which skips check:standards for a scripts/ diff — and this
    // assertion is about the scan half's position relative to the check:standards half
    const withScan = resolveDefaultGate({ runGit: git(['scripts/lib/new-thing.mjs']), env: { WE_VERIFY_STANDARDS: 'always' }, fileExists: () => true });
    expect(withScan.scanCommands.length).toBeGreaterThan(0);
    expect(withScan.command).toContain(SCAN_FILES_ENV);
    expect(withScan.command.indexOf('vitest related')).toBeLessThan(withScan.command.indexOf(SCAN_FILES_ENV));
    expect(withScan.command.indexOf(SCAN_FILES_ENV)).toBeLessThan(withScan.command.indexOf('check:standards'));
    const docs = resolveDefaultGate({ runGit: git(['docs/readme.md']), env: {}, fileExists: () => true });
    expect(docs.scanCommands).toEqual([`${SCAN_FILES_ENV}='[]' npx vitest run 'scripts/lib/__tests__/constellation-ownership.test.mjs' --testTimeout=15000 --hookTimeout=30000`]);
    expect(docs.command).toContain(docs.scanCommands[0]);
    // a checkout without the scanner tests (a sibling repo, a fixture) gets no scan half, and so no missing-file failure
    expect(resolveDefaultGate({ runGit: git(['scripts/lib/new-thing.mjs']), env: {}, fileExists: () => false }).scanCommands).toEqual([]);
    expect(resolveDefaultGate({ runGit: git(['scripts/lib/new-thing.mjs']), env: {} }).scanCommands).toEqual([]);
  });
});

// ── The guard: a scanning test cannot exist unmarked ──────────────────────────────────────────────────────
// A "scanner" = a test that walks the real repo tree (or `git ls-files` of it) to enforce a rule. Heuristic, so
// it errs toward detecting; the answer to a detection is to mark the test (REPO_SCAN_TESTS) or defer it with a
// reason (DEFERRED_SCAN_TESTS) — either way a human decides, which is the point.
const FROM_CHECKOUT = String.raw`(?:path\.)?(?:join|resolve)\(\s*(?:__dirname|here|import\.meta\.dirname|dirname\(fileURLToPath\(import\.meta\.url\)\)|ROOT|REPO_ROOT|repoRoot|REPO)\s*,\s*['"](?:\.\.|src|scripts|blocks|docs|skills-src|backlog)\b`;
const SCANNER_SHAPES = [
  /ls-files[^;]{0,200}cwd:\s*(ROOT|root|REPO_ROOT|repoRoot|REPO)\b/s,
  /readdirSync\([^)]*\b(ROOT|root|REPO_ROOT)\b[^)]*recursive/s,
  /(?:const walk = |function walk\()/,
  /readdirSync\(\s*(?:resolve|join)\((?:ROOT|root)/,
  // git asked for the tracked files, or searched, in this checkout (not in a throwaway one named by `cwd`)
  /(?:execFileSync|spawnSync)\(\s*'git',\s*\[\s*(?:'-C',\s*(?:ROOT|REPO_ROOT|repoRoot),\s*)?'(?:ls-files|ls-tree|grep)'[^\]]*\]\s*,\s*\{(?![^}]*\bcwd(?!:\s*(?:ROOT|REPO_ROOT|repoRoot|REPO)\b))/,
  // a folder of the checkout, found from the test's own place or the root, then listed (at once or by name)
  new RegExp(String.raw`\b(?:const|let) (\w+) = ${FROM_CHECKOUT}[^;\n]*;[\s\S]*readdirSync\(\s*\1\b`),
  new RegExp(String.raw`readdirSync\(\s*${FROM_CHECKOUT}`),
  /readdirSync\(\s*(?:repoRoot|REPO_ROOT)\s*[,)]/,
  /readdirSync\(\s*['"](?:src|scripts|blocks|docs|skills-src|backlog)\b/,
];
// REPO-SCAN-LIST-1: exclude a descendant of an index-mode 120000 link only when the indexed target
// supplies the same relative test through an independently listed path with identical bytes. Unique or
// divergent copies and ordinary untracked tests remain visible. Incomplete duplicate evidence must throw.
// REPO-SCAN-LIST-2: preserve the caller's environment except pathspec overrides on every git call.
// Refuse an empty or self-path-missing registry listing with the observed length and set override names.
const PATHSPEC_ENV_KEYS = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];
const trackedTests = (cwd = root, run = execFileSync, read = readFileSync, env = process.env) => {
  const gitEnv = { ...env };
  for (const key of PATHSPEC_ENV_KEYS) delete gitEnv[key];
  const options = { encoding: 'utf8', maxBuffer: 1 << 28, cwd, env: gitEnv };
  const listed = run('git', ['ls-files', '-z', '-co', '--exclude-standard', '--', '*.test.mjs', '*.test.ts', '*.test.js'], options);
  if (typeof listed !== 'string') throw new TypeError('REPO-SCAN-LIST-1: test listing must be UTF-8 text');
  const index = run('git', ['ls-files', '-s', '-z'], options);
  if (typeof index !== 'string') throw new TypeError('REPO-SCAN-LIST-1: index listing must be UTF-8 text');
  if (index && !index.endsWith('\0')) throw new Error('REPO-SCAN-LIST-1: unterminated index listing');
  const links = [];
  for (const entry of index ? index.slice(0, -1).split('\0') : []) {
    const record = /^([0-9]{6}) ([0-9a-f]{40}|[0-9a-f]{64}) ([0-9])\t([\s\S]+)$/i.exec(entry);
    if (!record) throw new Error('REPO-SCAN-LIST-1: malformed index record');
    if (record[1] === '120000') {
      if (record[3] !== '0' || links.some((link) => link.path === record[4])) {
        throw new Error('REPO-SCAN-LIST-1: ambiguous indexed link');
      }
      links.push({ path: record[4], prefix: `${record[4]}/`, oid: record[2] });
    }
  }
  const files = listed.split('\0').filter((f) => f && !f.includes('node_modules'));
  const authoritative = new Set(files.filter((f) => !links.some((link) => f.startsWith(link.prefix))));
  return files.filter((file) => {
    const link = links.find((entry) => file.startsWith(entry.prefix));
    if (!link) return true;
    if (link.target === undefined) {
      const target = run('git', ['cat-file', 'blob', link.oid], { ...options, timeout: 5_000 });
      if (typeof target !== 'string' || !target || target.includes('\0') || Buffer.byteLength(target) > 4096) {
        throw new Error('REPO-SCAN-LIST-1: invalid indexed link target');
      }
      link.target = target;
    }
    const canonical = relative(cwd, resolve(cwd, dirname(link.path), link.target, file.slice(link.prefix.length)));
    // An outside or separately excluded target cannot account for this file in either guard.
    if (isAbsolute(canonical) || canonical === '..' || canonical.startsWith('../') || !authoritative.has(canonical)) return true;
    try {
      return !read(join(cwd, file)).equals(read(join(cwd, canonical)));
    } catch (cause) {
      throw new Error('REPO-SCAN-LIST-1: duplicate bytes unreadable', { cause });
    }
  });
};

const guardListing = (run = execFileSync, read = readFileSync, env = process.env) => {
  const files = trackedTests(root, run, read, env);
  const self = 'scripts/__tests__/repo-scan-tests.test.mjs';
  if (!files.includes(self)) {
    const setKeys = PATHSPEC_ENV_KEYS.filter(key => env[key] !== undefined);
    throw new Error(`REPO-SCAN-LIST-2: missing ${self}; listing length ${files.length}; pathspec variables set: ${setKeys.join(', ') || 'none'}`);
  }
  return files;
};

describe('trackedTests (REPO-SCAN-LIST-1)', () => {
  const target = 'skills-src/conveyor/__tests__/a.test.mjs';
  const link = '.claude/skills';
  const sha = 'a'.repeat(40);
  const enumeration = `${target}\0`;
  const index = `100644 ${sha} 0\t${target}\0`;

  const withRepo = (check) => {
    const cwd = mkdtempSync(join(tmpdir(), 'repo-scan-list-'));
    try {
      // Git sees only fixture config, hooks and identity; no host checkout or user config is read.
      const config = join(cwd, 'fixture.gitconfig');
      writeFileSync(config, '');
      const env = {
        PATH: process.env.PATH, HOME: cwd, XDG_CONFIG_HOME: cwd, TMPDIR: cwd,
        GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_CONFIG_SYSTEM: config,
        GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
        GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z', LC_ALL: 'C',
      };
      const run = (command, args, options) => execFileSync(command, args, { ...options, env, timeout: 5_000 });
      const git = (...args) => run('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
      const write = (path, content = '// fixture\n') => {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), content);
      };
      const commit = () => {
        git('add', '--', 'skills-src', '.claude');
        git('-c', 'user.email=fixture@example.test', '-c', 'user.name=Fixture',
          '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'fixture');
      };
      const copyLink = (path = link, source = 'skills-src') => {
        rmSync(join(cwd, path));
        cpSync(join(cwd, source), join(cwd, path), { recursive: true });
      };
      git('-c', 'init.defaultBranch=fixture', 'init', '--quiet', '--template=', '.');
      write(target);
      mkdirSync(join(cwd, '.claude'));
      symlinkSync('../skills-src', join(cwd, link));
      commit();
      return check({ cwd, run, git, write, commit, copyLink, list: () => trackedTests(cwd, run) });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  };

  it('real directory copy under a tracked symlink is not listed', () => withRepo(({ copyLink, list }) => {
    copyLink();
    expect(list()).toEqual([target]);
  }));

  const scannerSource = `// ${SCAN_TEST_TAG} scope=files\n// ls-files cwd: root\n`;
  const fixtureFindings = (cwd, files) => ({
    unaccounted: files.filter((file) => file !== target
      && SCANNER_SHAPES.some((shape) => shape.test(readFileSync(join(cwd, file), 'utf8')))),
    tagged: files.filter((file) => readFileSync(join(cwd, file), 'utf8').includes(`${SCAN_TEST_TAG} scope=`)),
  });

  it('materialized identical copy is deduped and both guards pass', () => withRepo(({ cwd, write, commit, copyLink, list }) => {
    write(target, scannerSource);
    commit();
    copyLink();
    const files = list();
    expect(files).toEqual([target]);
    expect(fixtureFindings(cwd, files)).toEqual({ unaccounted: [], tagged: [target] });
  }));

  it('materialized divergent copy is counted and both guards detect it', () => withRepo(({ cwd, write, commit, copyLink, list }) => {
    write(target, scannerSource);
    commit();
    copyLink();
    const divergent = `${link}/conveyor/__tests__/a.test.mjs`;
    write(divergent, `${scannerSource}// divergent\n`);
    const files = list();
    expect(files).toEqual([divergent, target]);
    expect(fixtureFindings(cwd, files)).toEqual({ unaccounted: [divergent], tagged: [divergent, target] });
  }));

  it('extra test only in the materialized directory is counted and both guards detect it', () => withRepo(({ cwd, write, commit, copyLink, list }) => {
    write(target, scannerSource);
    commit();
    copyLink();
    const extra = `${link}/conveyor/__tests__/b.test.mjs`;
    write(extra, scannerSource);
    const files = list();
    expect(files).toEqual([extra, target]);
    expect(fixtureFindings(cwd, files)).toEqual({ unaccounted: [extra], tagged: [extra, target] });
  }));

  it('a retargeted live symlink cannot replace the indexed target as duplicate evidence', () => withRepo(({ cwd, run, write }) => {
    rmSync(join(cwd, link));
    write('other-src/conveyor/__tests__/a.test.mjs', '// divergent target\n');
    symlinkSync('../other-src', join(cwd, link));
    const alias = `${link}/conveyor/__tests__/a.test.mjs`;
    const listedAlias = (command, args, options) => {
      const result = run(command, args, options);
      return args.includes('-co') ? `${result}${alias}\0` : result;
    };
    expect(trackedTests(cwd, listedAlias)).toContain(alias);
  }));

  it('missing canonical bytes refuse duplicate exclusion', () => withRepo(({ cwd, copyLink, list }) => {
    copyLink();
    rmSync(join(cwd, target));
    expect(() => list()).toThrow();
  }));

  it.each([
    ['throws', new Error('fixture blob failed')],
    ['times out', Object.assign(new Error('fixture blob timed out'), { code: 'ETIMEDOUT' })],
    ['returns a non-string', null],
    ['is empty', ''],
    ['contains a NUL', '../skills-src\0'],
    ['is oversized', 'x'.repeat(4097)],
  ])('fail closed: indexed link target %s', (_name, failure) => withRepo(({ cwd, run, copyLink }) => {
    copyLink();
    let reads = 0;
    const injected = (command, args, options) => {
      if (args[0] !== 'cat-file') return run(command, args, options);
      reads++;
      if (failure instanceof Error) throw failure;
      return failure;
    };
    expect(() => trackedTests(cwd, injected)).toThrow();
    expect(reads).toBe(1);
  }));

  it.each(['canonical', 'copy'])('fail closed: %s byte read fails', (which) => withRepo(({ cwd, run, copyLink }) => {
    copyLink();
    const failed = join(cwd, which === 'canonical' ? target : `${link}/conveyor/__tests__/a.test.mjs`);
    const read = (path) => {
      if (path === failed) throw Object.assign(new Error('fixture read refused'), { code: 'EACCES' });
      return readFileSync(path);
    };
    expect(() => trackedTests(cwd, run, read)).toThrow();
  }));

  it('intact symlink lists the target once', () => withRepo(({ list }) => {
    expect(list()).toEqual([target]);
  }));

  it('second tracked link is also excluded', () => withRepo(({ cwd, git, write, copyLink, list }) => {
    const secondTarget = 'agent-memory-src/b.test.mjs';
    write(secondTarget);
    symlinkSync('../agent-memory-src', join(cwd, '.claude/agent-memory'));
    git('add', '--', 'agent-memory-src', '.claude/agent-memory');
    git('-c', 'user.email=fixture@example.test', '-c', 'user.name=Fixture',
      '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'second link');
    copyLink('.claude/agent-memory', 'agent-memory-src');
    expect(list()).toEqual([secondTarget, target]);
  }));

  it('a regular tracked directory under `.claude/` is still listed', () => withRepo(({ write, commit, list }) => {
    const regular = '.claude/regular/c.test.mjs';
    write(regular);
    commit();
    expect(list()).toEqual([regular, target]);
  }));

  it('prefix sibling `.claude/skills-extra/` is not excluded', () => withRepo(({ write, list }) => {
    const sibling = '.claude/skills-extra/c.test.mjs';
    write(sibling);
    expect(list()).toEqual([sibling, target]);
  }));

  it('a tracked link missing on disk (deleted) lists no copies', () => withRepo(({ cwd, list }) => {
    rmSync(join(cwd, link));
    expect(list()).toEqual([target]);
  }));

  it('divergent and unique copies under the link are both listed', () => withRepo(({ copyLink, write, list }) => {
    copyLink();
    write(`${link}/conveyor/__tests__/a.test.mjs`, '// divergent copy\n');
    write(`${link}/conveyor/__tests__/b.test.mjs`, '// unique copy\n');
    expect(list()).toEqual([
      `${link}/conveyor/__tests__/a.test.mjs`,
      `${link}/conveyor/__tests__/b.test.mjs`,
      target,
    ]);
  }));

  it('untracked new test is still listed', () => withRepo(({ write, list }) => {
    const untracked = 'new.test.ts';
    write(untracked);
    expect(list().sort()).toEqual([untracked, target].sort());
  }));

  it('node_modules entries stay excluded', () => withRepo(({ git, write, list }) => {
    write('node_modules/tracked.test.js');
    git('add', '--', 'node_modules/tracked.test.js');
    write('node_modules/untracked.test.mjs');
    expect(list()).toEqual([target]);
  }));

  it.each([
    ['spaces-only path survives', 'with space.test.mjs'],
    ['quoted and non-ASCII path survives NUL parsing', 'with "q" é.test.mjs'],
  ])('%s', (_name, filename) => withRepo(({ git, write, list }) => {
    const tracked = `tracked/${filename}`;
    const untracked = `untracked/${filename}`;
    write(tracked);
    git('add', '--', tracked);
    write(untracked);
    expect(list().sort()).toEqual([target, tracked, untracked].sort());
  }));

  it.each([
    ['first call throws', 0, new Error('fixture enumeration failed')],
    ['first call times out', 0, Object.assign(new Error('fixture enumeration timed out'), { code: 'ETIMEDOUT' })],
    ['first call returns a non-string', 0, null],
    ['second call throws', 1, new Error('fixture index failed')],
    ['second call times out', 1, Object.assign(new Error('fixture index timed out'), { code: 'ETIMEDOUT' })],
    ['second call returns a non-string', 1, Buffer.from(index)],
    ['non-empty link read lacks the trailing NUL', 1, index.slice(0, -1)],
    ['mode is not six digits', 1, `12000x ${sha} 0\t${link}\0`],
    ['object id is not hexadecimal', 1, `120000 ${'g'.repeat(40)} 0\t${link}\0`],
    ['object id is too short', 1, `120000 ${'a'.repeat(39)} 0\t${link}\0`],
    ['object id is too long', 1, `120000 ${'a'.repeat(65)} 0\t${link}\0`],
    ['stage is not one digit', 1, `120000 ${sha} 10\t${link}\0`],
    ['record has no tab', 1, `120000 ${sha} 0 ${link}\0`],
    ['path is empty', 1, `120000 ${sha} 0\t\0`],
  ])('fail closed: %s', (_name, failedCall, failure) => withRepo(({ cwd }) => {
    const calls = [];
    const run = (command, args, options) => {
      calls.push({ command, args, options });
      if (calls.length - 1 === failedCall) {
        if (failure instanceof Error) throw failure;
        return failure;
      }
      return enumeration;
    };
    expect(() => trackedTests(cwd, run)).toThrow();
    expect(calls).toHaveLength(failedCall + 1);
  }));

  it.each([
    ['tab', 'link\tname', 40],
    ['newline', 'link\nname', 40],
    ['spaces', 'link name', 64],
  ])('valid-record path containing %s survives the first-tab split', (_name, path, hashLength) => withRepo(({ cwd, write }) => {
    const alias = `${path}/conveyor/__tests__/a.test.mjs`;
    write(alias);
    const oid = 'b'.repeat(hashLength);
    const calls = [];
    const run = (command, args) => {
      calls.push([command, args]);
      if (calls.length === 1) return `${target}\0${alias}\0`;
      if (calls.length === 2) return `120000 ${oid} 0\t${path}\0`;
      expect([command, args]).toEqual(['git', ['cat-file', 'blob', oid]]);
      return 'skills-src';
    };
    expect(trackedTests(cwd, run)).toEqual([target]);
    expect(calls).toHaveLength(3);
  }));

  it('empty index still lists untracked tests', () => withRepo(({ cwd }) => {
    let calls = 0;
    expect(trackedTests(cwd, () => ++calls === 1 ? enumeration : '')).toEqual([target]);
    expect(calls).toBe(2);
  }));

  it('buffer options', () => withRepo(({ cwd, run }) => {
    const calls = [];
    expect(trackedTests(cwd, (command, args, options) => {
      calls.push({ command, args, options });
      return run(command, args, options);
    })).toEqual([target]);
    expect(calls.map(({ command, args }) => [command, args])).toEqual([
      ['git', ['ls-files', '-z', '-co', '--exclude-standard', '--', '*.test.mjs', '*.test.ts', '*.test.js']],
      ['git', ['ls-files', '-s', '-z']],
    ]);
    const env = { ...process.env };
    delete env.GIT_LITERAL_PATHSPECS;
    delete env.GIT_GLOB_PATHSPECS;
    delete env.GIT_NOGLOB_PATHSPECS;
    delete env.GIT_ICASE_PATHSPECS;
    expect(calls.map(({ options }) => options)).toEqual([
      { encoding: 'utf8', maxBuffer: 1 << 28, cwd, env },
      { encoding: 'utf8', maxBuffer: 1 << 28, cwd, env },
    ]);
  }));

  it('large index parses', () => withRepo(({ cwd, run: realRun, copyLink }) => {
    copyLink();
    const record = `100644 ${sha} 0\tfixture/large-index-entry.mjs\0`;
    const large = record.repeat(Math.ceil((3 << 20) / record.length));
    expect(Buffer.byteLength(large)).toBeGreaterThanOrEqual(3 << 20);
    let calls = 0;
    const run = (command, args, options) => {
      calls++;
      const result = realRun(command, args, options);
      if (calls === 2) return large + result;
      if (calls === 3) expect(args[0]).toBe('cat-file');
      return result;
    };
    expect(trackedTests(cwd, run)).toEqual([target]);
    expect(calls).toBe(3);
  }));
});

describe('trackedTests pathspec environment (REPO-SCAN-LIST-2)', () => {
  const self = 'scripts/__tests__/repo-scan-tests.test.mjs';
  const keys = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];
  const fixtureEnv = (base, home) => {
    const env = { ...base };
    for (const key of [...keys, 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
      'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES',
      'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_CONFIG', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT']) delete env[key];
    for (const key of Object.keys(env)) if (/^GIT_CONFIG_(KEY|VALUE)_/.test(key)) delete env[key];
    return { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull, HOME: home, XDG_CONFIG_HOME: home,
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' };
  };
  const withFixture = (check, base = process.env) => {
    const cwd = mkdtempSync(join(tmpdir(), 'rsl2-'));
    try {
      const env = fixtureEnv(base, cwd);
      const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false',
        '-c', `core.hooksPath=${devNull}`, ...args], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 5_000 });
      git('init', '-q', '--template=');
      for (const path of ['a.test.mjs', 'pkg/sub/b.test.mjs', 'pkg/D.TEST.MJS']) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true });
        writeFileSync(join(cwd, path), '// fixture\n');
      }
      git('add', '--', '.');
      git('-c', 'user.name=rsl2', '-c', `user.email=${['rsl2', 'example.invalid'].join('@')}`,
        'commit', '-q', '--no-verify', '-m', 'fixture');
      writeFileSync(join(cwd, 'pkg/c.test.mjs'), '// untracked\n');
      return check({ cwd, env, git });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  };
  const expected = ['a.test.mjs', 'pkg/c.test.mjs', 'pkg/sub/b.test.mjs'];
  it('an inherited GIT_LITERAL_PATHSPECS=1 does not empty the listing', () => withFixture(({ cwd, env }) => {
    expect(trackedTests(cwd, execFileSync, readFileSync, { ...env, GIT_LITERAL_PATHSPECS: '1' }).sort()).toEqual(expected);
  }));
  it.each(keys.slice(1))('%s=1', (key) => withFixture(({ cwd, env }) => {
    expect(trackedTests(cwd, execFileSync, readFileSync, { ...env, [key]: '1' }).sort()).toEqual(expected);
  }));
  it('guardListing refuses an empty listing or one without its own path', () => {
    for (const [listed, env, count, variable] of [['', { GIT_LITERAL_PATHSPECS: '1' }, 0, keys[0]],
      ['one.test.mjs\0two.test.mjs\0', {}, 2, 'none'],
      ['one.test.mjs\0two.test.mjs\0three.test.mjs\0', { GIT_GLOB_PATHSPECS: '1', GIT_ICASE_PATHSPECS: '1' },
        3, 'GIT_GLOB_PATHSPECS, GIT_ICASE_PATHSPECS']]) {
      const run = (_command, args) => args.includes('-co') ? listed : '';
      let error;
      try {
        guardListing(run, () => Buffer.from(''), env);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(Error);
      const match = /^REPO-SCAN-LIST-2: missing (\S+); listing length (\d+); pathspec variables set: (.+)$/.exec(error.message);
      expect(match).not.toBeNull();
      expect(match[1]).toBe(self);
      expect(Number(match[2])).toBe(count);
      expect(match[3]).toBe(variable);
    }
  });
  it('every git call gets the supplied environment minus exactly the four keys', () => withFixture(({ cwd }) => {
    const given = { ...process.env, ...Object.fromEntries(keys.map(key => [key, '1'])), RSL2_PROBE: 'kept' };
    const before = { ...given };
    const expectedEnv = { ...given };
    for (const key of keys) delete expectedEnv[key];
    const calls = [];
    const run = (command, args, options) => {
      calls.push({ command, args, options });
      if (calls.length === 1) return 'skills-src/a.test.mjs\0alias/a.test.mjs\0';
      if (calls.length === 2) return `120000 ${'a'.repeat(40)} 0\talias\0`;
      return 'skills-src';
    };
    trackedTests(cwd, run, () => Buffer.from('// equal'), given);
    expect(calls).toHaveLength(3);
    expect(calls.some(call => call.args[0] === 'cat-file')).toBe(true);
    for (const { options } of calls) {
      expect(options.env).toEqual(expectedEnv);
      expect(options.env).not.toBe(given);
    }
    expect(given).toEqual(before);
  }));
  it('both registry checks go through guardListing', () => {
    for (const name of ['no detected scanner is unaccounted for',
      'every in-file tag is in the manifest (the mark cannot be applied without registering it)']) {
      expect([...registryCallbacks.keys()]).toContain(name);
      const source = registryCallbacks.get(name).toString();
      expect(source).toContain('guardListing(');
      expect(source).not.toContain('trackedTests(');
    }
  });
  it('no variable set lists the same three files', () => withFixture(({ cwd, env }) => {
    expect(trackedTests(cwd, execFileSync, readFileSync, env).sort()).toEqual(expected);
  }));
  it('a fixture-tree guardListing contains its own path', () => withFixture(({ cwd, env }) => {
    mkdirSync(dirname(join(cwd, self)), { recursive: true });
    writeFileSync(join(cwd, self), '// self\n');
    const run = (command, args, options) => execFileSync(command, args, { ...options, cwd });
    expect(guardListing(run, readFileSync, env)).toContain(self);
  }));
  it('hostile inherited git configuration cannot redirect or interrupt fixture setup', () => withFixture(({ cwd: decoy, git }) => {
    const hooks = join(decoy, 'hooks');
    mkdirSync(hooks);
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const before = git('rev-parse', 'HEAD');
    const hostile = { ...process.env, GIT_DIR: join(decoy, '.git'), GIT_WORK_TREE: decoy,
      GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: hooks,
      GIT_CONFIG_KEY_1: 'commit.gpgsign', GIT_CONFIG_VALUE_1: 'true' };
    withFixture(({ cwd, env }) => {
      expect(trackedTests(cwd, execFileSync, readFileSync, env).sort()).toEqual(expected);
    }, hostile);
    expect(git('rev-parse', 'HEAD')).toBe(before);
  }));
});

describe('guard: every repo-scanning test is marked or deferred with a reason', () => {
  // WHOLE_REPO_TESTS doesn't count here: it carries no reason, and verify runs nothing by it.
  const accountedFor = (f, deferred = DEFERRED_SCAN_TESTS) => REPO_SCAN_TESTS.some((e) => e.test === f) || f in deferred;

  it('a scanner that only the measured choice names is unaccounted for', () => {
    const test = 'scripts/conveyor/__tests__/fix-procedure.test.mjs';
    expect(WHOLE_REPO_TESTS).toContain(test);
    const { [test]: reason, ...others } = DEFERRED_SCAN_TESTS;
    expect(reason).toBeTruthy();
    expect(accountedFor(test, others)).toBe(false);
  });

  it('no detected scanner is unaccounted for', () => {
    const unaccounted = guardListing().filter((f) => existsSync(join(root, f))
      && f !== 'scripts/__tests__/repo-scan-tests.test.mjs'
      && SCANNER_SHAPES.some((re) => re.test(readFileSync(join(root, f), 'utf8')))
      && !accountedFor(f));
    expect(unaccounted,`repo-scanning test(s) not in scripts/lib/repo-scan-tests.mjs — add to REPO_SCAN_TESTS (scoped via scopedScanFiles/scanScope when possible) or DEFERRED_SCAN_TESTS with a reason, else \`verify\` never runs them (#3887)`).toEqual([]);
  });

  it('the heuristic is not vacuous: it detects the known scanners', () => {
    // fixpresent-lines reads the tree through every break's own check, so it has no directory walk of its own to detect.
    for (const e of REPO_SCAN_TESTS.filter((x) => !['scripts/lib/__tests__/review-policy.conformance.test.mjs',
      'scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs'].includes(x.test))) {
      expect(SCANNER_SHAPES.some((re) => re.test(readFileSync(join(root, e.test), 'utf8'))) || e.test.includes('multi-repo'), e.test).toBe(true);
    }
  });

  it('every marked test exists, carries the in-file tag, and scoped ones honour the scope env', () => {
    for (const e of REPO_SCAN_TESTS) {
      const src = readFileSync(join(root, e.test), 'utf8');
      expect(src, e.test).toContain(`${SCAN_TEST_TAG} scope=${e.scope}`);
      if (e.scope === 'files') expect(src, e.test).toMatch(/scanScope|scopedScanFiles/);
      expect(e.inputs.length, e.test).toBeGreaterThan(0);
      for (const input of e.inputs) expect(existsSync(join(root, input)), `${e.test} input ${input}`).toBe(true);
    }
  });

  it('every in-file tag is in the manifest (the mark cannot be applied without registering it)', () => {
    const tagged = guardListing().filter((f) => existsSync(join(root, f)) && f !== 'scripts/__tests__/repo-scan-tests.test.mjs'
      && readFileSync(join(root, f), 'utf8').includes(`${SCAN_TEST_TAG} scope=`));
    expect(tagged.sort()).toEqual(REPO_SCAN_TESTS.map((e) => e.test).sort());
  });

  it('the whole-repo tests exist, and hold the ones whose reads no import or file name leads to', () => {
    for (const f of WHOLE_REPO_TESTS) expect(existsSync(join(root, f)), f).toBe(true);
    expect(new Set(WHOLE_REPO_TESTS).size).toBe(WHOLE_REPO_TESTS.length);
    expect(WHOLE_REPO_TESTS).toEqual(expect.arrayContaining([
      'scripts/operations/__tests__/audit-verdict.test.mjs', 'scripts/ci/__tests__/shard-assign.test.mjs',
      'conformance-vectors/__tests__/types.test.ts', 'scripts/__tests__/intents-plugs-fold-contracts.test.mjs',
    ]));
  });

  it('a deferred scanner is a whole-repo test unless it reads no more of the repo than its imports name', () => {
    // Temporary folders only, named sources only, or a copy vitest never runs.
    const narrow = [
      'scripts/lib/__tests__/lane-salvage-config', 'scripts/lib/__tests__/disk-floor',
      'scripts/readiness/__tests__/bundle-scan-tracked-sources-clean', 'scripts/readiness/__tests__/heavy-admission-sandbox-preflight',
      'scripts/readiness/__tests__/heavy-admission', 'scripts/__tests__/lane-pool-acquire-branch-missing',
      'scripts/conveyor/__tests__/stand-down', 'scripts/lib/__tests__/settings-registry',
      'scripts/lib/__tests__/daemon-host-guard', 'scripts/operations/__tests__/daemon-preflight',
      'scripts/conveyor/__tests__/reconcile-pass-read-only', 'scripts/readiness/__tests__/forge-cache-prune-running-record',
      'scripts/readiness/__tests__/forge-r352-sample-secret-files', 'scripts/readiness/__tests__/forge-exec-run',
      'scripts/backlog/__tests__/number-at-birth-cli', 'scripts/lib/__tests__/verify-retry-context',
      'scripts/conveyor/__tests__/review-referral-hold',
      'bun-trial/scripts/lib/__tests__/standards-sections', 'scripts/review-corpus/__tests__/gates',
      'scripts/lib/__tests__/daemon-rebuild', 'scripts/lib/__tests__/raised-by', 'scripts/lib/__tests__/collect-run-closure',
      'scripts/operations/__tests__/run', 'scripts/operations/__tests__/review-loop-cli',
      'scripts/__tests__/review-set-label.approval-prevention-filing',
    ].map((name) => `${name}.test.mjs`);
    // A soak file is in the choice by the rule for soak tests.
    const soak = Object.keys(DEFERRED_SCAN_TESTS).filter((f) => f.endsWith('.soak.test.mjs'));
    expect(Object.keys(DEFERRED_SCAN_TESTS).filter((f) => !WHOLE_REPO_TESTS.includes(f)).sort())
      .toEqual([...narrow, ...soak].sort());
  });

  it('the unit suite finds the inventory check that is deferred to its shards',async () => {
    const test = 'scripts/ci/__tests__/shard-assign.test.mjs';
    expect(DEFERRED_SCAN_TESTS[test]).toContain('the CI unit shards run it');
    expect(await listUnitTestFiles(root)).toContain(test);
  }, 30_000);

  it('deferred entries name real tests and carry a reason', () => {
    for (const [f, why] of Object.entries(DEFERRED_SCAN_TESTS)) {
      expect(existsSync(join(root, f)), f).toBe(true);
      expect(why.length, f).toBeGreaterThan(20);
    }
  });
});

// ── The #3887 regression, through the real scanning test ──────────────────────────────────────────────────
describe('#3887 regression: a NEW file with a repo literal is caught by the verify scan', () => {
  const rel = 'scripts/lib/__verify-scan-regression-3887.mjs';
  // The violating file lives ONLY in a throwaway tree (VERIFY_SCAN_ROOT): written into the live scripts/lib it would be
  // visible, for the whole child vitest run, to any other worker scanning the real tree in parallel (PR #3890 review).
  // Reuses the outer admission lease; standalone runs still enter the host queue.
  const run = (scanDir, gitEnv) => spawnSync(process.execPath, ['scripts/readiness/heavy-admission.mjs', 'run', '--local', '--wait-ms=900000', '--',
    'npx', 'vitest', 'run', MULTI, '-t', 'keeps every scanned source', '--reporter=dot'], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, ...gitEnv, [SCAN_FILES_ENV]: JSON.stringify([rel]), [SCAN_ROOT_ENV]: scanDir },
  });

  it('the scan root override is how a fixture stays out of the live tree', () => {
    expect(scanRoot('/live', {})).toBe('/live');
    expect(scanRoot('/live', { [SCAN_ROOT_ENV]: '' })).toBe('/live');
    expect(scanRoot('/live', { [SCAN_ROOT_ENV]: '/tmp/fixture' })).toBe('/tmp/fixture');
  });

  it('the gate selects the scan for the new file, and the scoped real test fails on it', () => {
    const fixture = mkdtempSync(join(tmpdir(), 'verify-scan-3887-'));
    let overlay;
    try {
      // The child Vitest cache reporter reads origin/main. Pin that read to fixture refs,
      // as in test-cache-shadow.test.mjs, while the scanner still reads the isolated source tree.
      overlay = makeGitOverlay(root);
      // isolation: the fixture is outside the checkout, and the file never exists in the live tree
      expect(relative(root, fixture).startsWith('..')).toBe(true);
      mkdirSync(join(fixture, 'scripts/lib'), { recursive: true });
      writeFileSync(join(fixture, 'scripts/lib/we-only-checks.json'), '[]\n');
      writeFileSync(join(fixture, rel), "export const slug = 'frontier-ui/frontierui';\n");
      expect(existsSync(join(root, rel))).toBe(false);

      expect(scanCommands({ changedFiles: [rel] })[0]).toContain(JSON.stringify([rel]));
      const scoped = run(fixture, overlay.env);
      expect(scoped.status, scoped.stdout + scoped.stderr).not.toBe(0);
      expect(scoped.stdout + scoped.stderr).toContain(rel);
      expect(scoped.stderr).toContain('location=local reason=--local');
      expect(existsSync(join(root, rel))).toBe(false);

      // and with the offending file gone the same scoped scan is green (the failure was the file, not the scoping)
      rmSync(join(fixture, rel));
      const clean = run(fixture, overlay.env);
      expect(clean.status, clean.stdout + clean.stderr).toBe(0);
    } finally {
      overlay?.cleanup();
      rmSync(fixture, { recursive: true, force: true });
    }
  }, 60_000);
});
