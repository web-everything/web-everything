/** @repo-scanning-test scope=files — source snapshots are scanned in a private fixture directory. */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { scanScope } from '../../../lib/repo-scan-tests.mjs';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';
import * as shape from '../breaks-shape.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

// Build-time source inputs only; runtime probes always use a private fixture root.
const sources = import.meta.glob('../breaks/*.mjs', { query: '?raw', import: 'default', eager: true });
const lists = import.meta.glob('../fixpresent-grandfather.json', { eager: true, import: 'default' });
const grandfather = Object.values(lists)[0];
const shapeSources = import.meta.glob('../breaks-shape.mjs', { query: '?raw', import: 'default', eager: true });
const pushAllowlists = import.meta.glob('../../../push-gate-allowlist.json', { eager: true, import: 'default' });
const descriptor = (fixPresent, id = 'new-fixture') => ({ id, title: 'fixture', card: 'fixture',
  fixedBy: { sha: 'abc1234', where: 'fixture' }, fixPresent, run: async () => ({}), judge: () => [] });
const fixture = (fn) => {
  const root = mkdtempSync(join(tmpdir(), 'fixpresent-'));
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

describe('declared fix presence', () => {
  it('refuses replacing the ancestry check with a raw push at the same site count', () => fixture((root) => {
    const file = 'scripts/conveyor/soak/breaks-shape.mjs';
    const entry = Object.values(pushAllowlists)[0].entries[file];
    const source = Object.values(shapeSources)[0];
    const ancestry = "'merge-base', '--is-ancestor', fixCommit, 'HEAD'";
    expect(source.split(ancestry)).toHaveLength(2);
    const mutated = source.replace(ancestry, "'push', 'origin', fixCommit");
    const path = join(root, 'breaks-shape.mjs');
    writeFileSync(path, source);
    expect(findRawPushes(readFileSync(path, 'utf8'), file, entry.commands)).toHaveLength(entry.sites);
    writeFileSync(path, mutated);
    const evidence = readFileSync(path, 'utf8');
    expect(findRawPushes(evidence, file)).toHaveLength(entry.sites);
    expect(() => findRawPushes(evidence, file, entry.commands)).toThrow(/not pinned/);
  }));
  it('a new break whose fixPresent is a function is refused', () => {
    expect(() => shape.validateBreakShape(descriptor(() => true), 'fixture.mjs')).toThrow(/grandfather/);
  });
  it('a grandfathered break with a function fixPresent is accepted', () => {
    expect(grandfather?.length).toBeGreaterThan(0);
    const b = descriptor(() => true, grandfather?.[0]);
    expect(shape.validateBreakShape(b, 'fixture.mjs')).toBe(b);
  });
  it.each([{ marker: 'FIX_PRESENT' }, { fixCommit: 'abc1234' }])('accepts declared form %j', (form) => {
    const b = descriptor(form);
    expect(shape.validateBreakShape(b, 'fixture.mjs')).toBe(b);
  });
  it.each([undefined, {}, { marker: '' }, { fixCommit: 'HEAD' }, { marker: 'X', fixCommit: 'abc1234' }])('refuses incomplete or ambiguous form %j', (form) => {
    expect(() => shape.validateBreakShape(descriptor(form), 'fixture.mjs')).toThrow();
  });
  it('the grandfather list never grows', () => {
    expect(Array.isArray(grandfather)).toBe(true);
    expect(grandfather.length).toBeLessThanOrEqual(484);
    expect(new Set(grandfather).size).toBe(grandfather.length);
  });
  it('every grandfathered id is a real break', () => fixture((root) => {
    const ids = [];
    const scope = scanScope();
    mkdirSync(join(root, 'breaks'));
    for (const [file, source] of Object.entries(sources)) {
      if (file.endsWith('.test.mjs') || file.endsWith('/index.mjs')) continue;
      const path = join(root, 'breaks', file.split('/').pop());
      // Global membership is a metadata invariant, like the pinned count above.
      // Only changed source files are materialized and scanned in a scoped run.
      const relative = `scripts/conveyor/soak/breaks/${file.split('/').pop()}`;
      if (!scope || scope.has(relative)) writeFileSync(path, source);
      const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      let object = ast.statements.find(ts.isExportAssignment)?.expression;
      if (object && ts.isIdentifier(object)) {
        object = ast.statements.filter(ts.isVariableStatement)
          .flatMap(n => [...n.declarationList.declarations]).find(n => n.name.text === object.text)?.initializer;
      }
      expect(object && ts.isObjectLiteralExpression(object)).toBe(true);
      const id = object.properties.find(p => p.name?.text === 'id')?.initializer?.text;
      expect(typeof id).toBe('string');
      ids.push(id);
    }
    for (const file of readdirSync(join(root, 'breaks'))) {
      const source = readFileSync(join(root, 'breaks', file), 'utf8');
      const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      let object = ast.statements.find(ts.isExportAssignment)?.expression;
      if (object && ts.isIdentifier(object)) {
        object = ast.statements.filter(ts.isVariableStatement)
          .flatMap(n => [...n.declarationList.declarations]).find(n => n.name.text === object.text)?.initializer;
      }
      const id = object.properties.find(p => p.name?.text === 'id')?.initializer?.text;
      const presence = object.properties.find(p => p.name?.text === 'fixPresent');
      expect(presence, `missing fixPresent in ${file}`).toBeDefined();
      // Methods, shorthand references and callable initializers all require grandfathering.
      const behavioural = !presence.initializer || !ts.isObjectLiteralExpression(presence.initializer);
      if (behavioural) expect(grandfather, `unlisted behavioural fixPresent in ${file}`).toContain(id);
    }
    expect(Array.isArray(grandfather)).toBe(true);
    expect(grandfather.filter(id => !ids.includes(id))).toEqual([]);
  }));
  it('removing both halves of a fix makes the soak fail, not pass', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fixpresent-'));
    try {
    const path = join(root, 'fix.mjs');
    const b = descriptor({ marker: 'FIX_PRESENT' });
    const git = vi.fn((_args) => readFileSync(path, 'utf8').includes('export const FIX_PRESENT') ? 'fix.mjs' : '');
    writeFileSync(path, 'export const FIX_PRESENT = true; export const behaviour = true;');
    expect(shape.resolveFixPresent(b, root, { git })).toBe(true);
    writeFileSync(path, 'export const behaviour = false;');
    // Presence is absent, but an unexpected successful broken scenario must fail it.fails.
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
    let body;
    const register = (_title, fn) => { body = fn; };
    register.fails = () => { throw new Error('declared break must never use expected-fail'); };
    defineBreakTest(b, { root, git, testApi: { describe: (_name, fn) => fn(), it: register, expect } });
    await expect(body()).rejects.toThrow();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('fixCommit ancestry falls back to patch-id, and refuses when neither matches', () => fixture((root) => {
    const b = descriptor({ fixCommit: 'abc1234' });
    const git = vi.fn((args, input) => {
      if (args[0] === 'merge-base') throw new Error('not ancestor');
      if (args[0] === 'show') return 'fix patch';
      if (args[0] === 'log') return 'tree patches';
      if (args[0] === 'patch-id') return input === 'fix patch' ? 'patch1 commit1' : 'patch1 commit2';
      throw new Error('unexpected git');
    });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(true);
    git.mockImplementation((args, input) => {
      if (args[0] === 'merge-base') throw new Error('not ancestor');
      if (args[0] === 'show') return 'fix patch';
      if (args[0] === 'log') return 'tree patches';
      return input === 'fix patch' ? 'patch1 commit1' : 'patch2 commit2';
    });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
    git.mockImplementation(() => { throw new Error('unreadable'); });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
  }));
  it('finds a cherry-picked fix between unrelated commits using real patch-id history', () => fixture((root) => {
    // No remotes, host configuration, ambient Git variables, clock or checkout participate.
    const env = {
      HOME: root, XDG_CONFIG_HOME: root, TMPDIR: root, TZ: 'UTC', LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    };
    const patchOutputs = [];
    const git = (args, input) => {
      const output = execFileSync('git', [
      '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args,
    ], { cwd: root, env, input, encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024, stdio: 'pipe' });
      if (args[0] === 'patch-id') patchOutputs.push(output);
      return output;
    };
    const commitFile = (name, contents) => {
      writeFileSync(join(root, name), contents);
      git(['add', '--', name]);
      git(['commit', '-m', name]);
      return git(['rev-parse', 'HEAD']).trim();
    };
    git(['init', '--template=', '--initial-branch=base']);
    writeFileSync(join(root, 'before.txt'), 'before\n');
    writeFileSync(join(root, 'after.txt'), 'after\n');
    git(['add', '--', 'before.txt', 'after.txt']);
    const base = commitFile('base.txt', 'base\n');
    const fixCommit = commitFile('base.txt', 'base\nfixed\n');
    git(['checkout', '-b', 'replay', base]);
    commitFile('before.txt', 'unrelated before\n');
    git(['cherry-pick', fixCommit]);
    const cherryPick = git(['rev-parse', 'HEAD']).trim();
    commitFile('after.txt', 'unrelated after\n');
    expect(() => git(['merge-base', '--is-ancestor', fixCommit, 'HEAD'])).toThrow();
    const b = descriptor({ fixCommit });
    expect(shape.resolveFixPresent(b, root, { git })).toBe(true);
    const fixPatchId = patchOutputs[0].trim().split(/\s+/)[0];
    expect(patchOutputs[1].trim().split('\n')).toContain(`${fixPatchId} ${cherryPick}`);
    git(['checkout', '-b', 'without-fix', base]);
    commitFile('other.txt', 'no equivalent patch\n');
    expect(shape.resolveFixPresent(b, root, { git })).toBe(false);
  }));
  it('oversized marker evidence refuses presence for human review', () => fixture((root) => {
    const git = () => Array.from({ length: 1025 }, (_, i) => `fix${i}.mjs`).join('\n');
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX' }), root, { git })).toBe(false);
  }));
  it('marker comments cannot masquerade as exported evidence', () => fixture((root) => {
    writeFileSync(join(root, 'fix.mjs'), '// export const FIX_PRESENT = true;');
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), root,
      { git: () => 'fix.mjs' })).toBe(false);
  }));
  it('unreadable marker evidence refuses presence', () => fixture((root) => {
    expect(shape.resolveFixPresent(descriptor({ marker: 'FIX_PRESENT' }), root,
      { git: () => { throw new Error('unreadable'); } })).toBe(false);
  }));
});
