/**
 * @repo-scanning-test scope=full — asks every break its fix-presence question against this checkout; imports none of
 * the sources it judges.
 *
 * The soak shards do not run on a pull request, so a change that drops a line or a marker a break recognises its
 * repair by was first seen in the merge queue. This asks every break what the soak run asks
 * (`resolveFixPresent`), without running a scenario. It catches lost lines and markers only: a break that recognises
 * its repair by behaviour is not judged here and needs no marker. A break whose question throws is reported.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REPO_SCAN_TESTS } from '../../../lib/repo-scan-tests.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BREAKS_DIR = join(HERE, '..', 'breaks');
const ROOT = resolve(HERE, '..', '..', '..', '..');

// Breaks whose text is already gone on main, each with why. Take an entry off once its break finds its fix again.
const KNOWN_ABSENT = Object.freeze({
  'critical-fix-inherited-route': '8782e59419 removed the "critical-work fallback" text when critical repairs went to Codex first',
  'overlay-main-sync-corrupt-alerts': '75313c5655 replaced rateLimitedAlert with the two-hour streak alert',
});

// Runs in a plain node process, because some break modules need a forks pool to load. It loads the registry and calls
// resolveFixPresent. A node child that a check would start to replay behaviour is first answered with an empty "ok"
// without starting it: such children are slow and can time out on a busy runner. A check that needs the child's answer
// throws on the empty one, and is then asked again with its children really started. The other wrappers only take
// notes, so that a failure can name the file and the text. A second argument names a module whose default export is a
// list of breaks to ask instead of the registry (for the planted case below).
const PROBE = `
import fs from 'node:fs';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverModuleFiles } from '../../registry-discovery.mjs';
import { resolveFixPresent } from '../breaks-shape.mjs';
import { BREAKS } from './index.mjs';

const root = process.argv[1], fileById = new Map();
for (const file of discoverModuleFiles('.')) fileById.set((await import(pathToFileURL(join(process.cwd(), file)).href)).default.id, file);

const { readFileSync, existsSync } = fs, { spawnSync, execFileSync } = cp;
const { includes, indexOf } = String.prototype, { test } = RegExp.prototype;
const isNode = (command) => command === process.execPath || command === 'node';
// A "no" to "does the history hold this commit?" says nothing about a line or a marker only when git itself shows
// that this checkout is shallow, does not have the named commit and does have the one it is compared with. In every
// other case, a failing git or an answer that cannot be read too, the question counts. Both are looked up by the same
// git, in the same place, as the question. merge-base is git's subcommand: after an optional env git and -C pair.
const unfetched = (command, args, options) => {
  // On GitHub a "no" always counts, since each job brings main's full history; CI is also set where it is cut.
  if (process.env.GITHUB_ACTIONS || !Array.isArray(args)) return false;
  let at = command === 'git' ? 0 : command === 'env' && args[0] === 'git' ? 1 : -1;
  if (at < 0) return false;
  if (args[at] === '-C') at += 2;
  // A word too many or too few makes git refuse the command, whatever the history holds.
  if (args.length !== at + 4) return false;
  const [subcommand, flag, commit, target] = args.slice(at);
  if (subcommand !== 'merge-base' || flag !== '--is-ancestor' || !/^[0-9a-f]{7,40}$/i.test(commit)) return false;
  const git = (more, input) => spawnSync(command, [...args.slice(0, at), ...more], { cwd: options?.cwd,
    env: { ...(options?.env ?? process.env), GIT_NO_LAZY_FETCH: '1' }, input, encoding: 'utf8', timeout: 5000 });
  const lines = (answer) => answer.status === 0 ? String(answer.stdout).trim().split('\\n') : [];
  if (String(lines(git(['rev-parse', '--is-shallow-repository']))) !== 'true') return false;
  const name = commit + '^{commit}';
  const found = lines(git(['cat-file', '--batch-check'], name + '\\n' + target + '^{commit}\\n'));
  return found.length === 2 && found[0] === name + ' missing' && / commit [0-9]+$/.test(found[1]);
};
const repoPath = (path) => {
  if (typeof path === 'number') return null;
  const name = relative(root, path instanceof URL ? fileURLToPath(path) : String(path));
  return name === '..' || name.startsWith('..' + sep) || isAbsolute(name) ? null : name;
};
function ask(b, fakeNode) {
  const sources = new Map(), reads = new Set(), notes = new Set();
  let asked = false, faked = false;
  const miss = (text, wanted) => {
    const path = sources.get(String(text));
    if (path) notes.add(path + ' does not have ' + wanted);
  };
  const absent = (path) => {
    const name = repoPath(path);
    if (name === null) return;
    reads.add(name);
    notes.add(name + ' is not there');
  };
  fs.readFileSync = function (path, ...rest) {
    let out;
    try { out = readFileSync.call(this, path, ...rest); }
    catch (e) { absent(path); throw e; }
    const name = repoPath(path);
    if (name !== null) {
      reads.add(name);
      if (typeof out === 'string') sources.set(out, name);
    }
    return out;
  };
  fs.existsSync = (path) => { const found = existsSync(path); if (!found) absent(path); return found; };
  cp.spawnSync = (command, ...rest) => {
    if (!isNode(command)) { asked ||= !unfetched(command, ...rest); return spawnSync(command, ...rest); }
    if (!fakeNode) return spawnSync(command, ...rest);
    faked = true;
    return { status: 0, signal: null, stdout: '', stderr: '' };
  };
  cp.execFileSync = (command, ...rest) => {
    if (!isNode(command)) { asked ||= !unfetched(command, ...rest); return execFileSync(command, ...rest); }
    if (!fakeNode) return execFileSync(command, ...rest);
    faked = true;
    return '';
  };
  syncBuiltinESMExports();
  String.prototype.includes = function (wanted, ...rest) {
    const found = includes.call(this, wanted, ...rest);
    if (!found) miss(this, JSON.stringify(wanted));
    return found;
  };
  String.prototype.indexOf = function (wanted, ...rest) {
    const at = indexOf.call(this, wanted, ...rest);
    if (at < 0) miss(this, JSON.stringify(wanted));
    return at;
  };
  RegExp.prototype.test = function (text) {
    const found = test.call(this, text);
    if (!found) miss(text, 'a match for ' + String(this));
    return found;
  };
  let present = false, error = '';
  try { present = resolveFixPresent(b, root); }
  catch (e) { error = String(e.message ?? e); }
  finally {
    Object.assign(fs, { readFileSync, existsSync });
    Object.assign(cp, { spawnSync, execFileSync });
    syncBuiltinESMExports();
    Object.assign(String.prototype, { includes, indexOf });
    RegExp.prototype.test = test;
  }
  return { present, error, reads, notes, asked, faked };
}

const planted = process.argv[2];
const rows = [];
for (const b of planted ? (await import(planted)).default : BREAKS) {
  // A fixCommit break recognises its repair by history, not by text or marker.
  if (b.fixPresent.fixCommit) continue;
  let answer = ask(b, true);
  if (answer.error && answer.faked) answer = ask(b, false);
  const { present, error, reads, notes, asked } = answer;
  // False without a throw, with nothing read and nothing asked of git or another tool, is a behaviour answer, which is
  // not judged here.
  if (present || !(b.fixPresent.marker || reads.size || asked || error)) continue;
  const looksFor = b.fixPresent.marker
    ? 'exactly one export named ' + b.fixPresent.marker + ' in a tracked .mjs or .js file'
    : notes.size ? [...notes].join('; ') : 'see its fixPresent: ' + String(b.fixPresent);
  rows.push({ id: b.id, file: 'scripts/conveyor/soak/breaks/' + (fileById.get(b.id) ?? fileById.get(b.id.split('/')[0])),
    looksFor: looksFor + (error ? ' (it threw: ' + error + ')' : ''), reads: [...reads] });
}
process.stdout.write(JSON.stringify(rows), () => process.exit(0));
`;

const probe = (...more) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', PROBE, ROOT, ...more],
  { cwd: BREAKS_DIR, encoding: 'utf8', timeout: 110_000, maxBuffer: 8 * 1024 * 1024 }));

// Expanded cases inherit their owner's permission to use a function and its source filename.
const [OWNER] = JSON.parse(readFileSync(join(HERE, '..', 'fixpresent-grandfather.json'), 'utf8'));
const PLANTED_ID = `${OWNER}/planted`;
const PLANTED_FILE = `scripts/conveyor/soak/breaks/${OWNER}.mjs`;
const plantedProbe = (body, imports = '') => probe(`data:text/javascript,${encodeURIComponent(`
  ${imports}
  export default [{ id: ${JSON.stringify(PLANTED_ID)}, title: 't', card: 'c',
    fixedBy: { sha: 's', where: 'w' }, run() {}, judge() {}, fixPresent(root) { ${body} } }];
`)}`);

describe('soak breaks — the lines they recognise their repair by are still there', () => {
  it('reports a planted missing repair line with its scenario, file, and missing text', () => {
    const wanted = 'PLANTED_REPAIR_TEXT_8143';
    const rows = plantedProbe(`return readFileSync(join(root, 'package.json'), 'utf8').includes(${JSON.stringify(wanted)});`,
      `import { readFileSync } from 'node:fs'; import { join } from 'node:path';`);
    expect(rows).toEqual([{ id: PLANTED_ID, file: PLANTED_FILE,
      looksFor: `package.json does not have ${JSON.stringify(wanted)}`, reads: ['package.json'] }]);
  }, 120_000);

  it.each([
    ['indexOf', "text.indexOf(wanted) >= 0"],
    ['RegExp.test', 'new RegExp(wanted).test(text)'],
  ])('reports missing repair text found with %s through a file URL', (_method, check) => {
    const wanted = 'PLANTED_REPAIR_TEXT_8143';
    const rows = plantedProbe(`
      const text = readFileSync(pathToFileURL(join(root, 'scripts', '..', 'package.json')), 'utf8');
      const wanted = ${JSON.stringify(wanted)};
      return ${check};
    `, `import { readFileSync } from 'node:fs'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';`);
    expect(rows).toEqual([{ id: PLANTED_ID, file: PLANTED_FILE,
      looksFor: _method === 'indexOf' ? `package.json does not have ${JSON.stringify(wanted)}`
        : `package.json does not have a match for /${wanted}/`, reads: ['package.json'] }]);
  }, 120_000);

  it.each(['existsSync', 'readFileSync'])('reports a missing source file checked by %s', (method) => {
    const rows = plantedProbe(`
      try { return ${method}(join(root, 'PLANTED_MISSING_SOURCE_8143.mjs')); } catch { return false; }
    `,
      `import { ${method} } from 'node:fs'; import { join } from 'node:path';`);
    expect(rows).toEqual([{ id: PLANTED_ID, file: PLANTED_FILE,
      looksFor: 'PLANTED_MISSING_SOURCE_8143.mjs is not there', reads: ['PLANTED_MISSING_SOURCE_8143.mjs'] }]);
  }, 120_000);

  it('reports the separate missing export marker diagnostic', () => {
    const marker = ['PLANTED', 'MISSING', 'EXPORT', '8143'].join('_');
    const rows = probe(`data:text/javascript,${encodeURIComponent(`export default [{
      id: ${JSON.stringify(PLANTED_ID)}, title: 't', card: 'c', fixedBy: { sha: 's', where: 'w' },
      run() {}, judge() {}, fixPresent: { marker: ${JSON.stringify(marker)} } }];`)}`);
    expect(rows).toEqual([{ id: PLANTED_ID, file: PLANTED_FILE,
      looksFor: `exactly one export named ${marker} in a tracked .mjs or .js file`, reads: [] }]);
  }, 120_000);

  it('ignores a behavior-only false fix-presence answer', () => {
    expect(plantedProbe('return false;')).toEqual([]);
  }, 120_000);

  // Small made-up repositories, so that the answer is the same on a full and on a shallow checkout of this one.
  // 'full' has two commits; 'shallow' is a depth-1 clone of it, so it lacks the first one.
  describe('a "no" to a question about history', () => {
    let dir, full, shallow, first, second;
    const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', input: '',
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid',
        GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } }).trim();
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'fixpresent-history-'));
      full = join(dir, 'full');
      shallow = join(dir, 'shallow');
      git(dir, 'init', '-q', '-b', 'main', full);
      const tree = git(full, 'mktree');
      first = git(full, 'commit-tree', tree, '-m', 'first');
      second = git(full, 'commit-tree', tree, '-p', first, '-m', 'second');
      git(full, 'update-ref', 'refs/heads/main', second);
      git(dir, 'clone', '-q', '--no-checkout', '--depth', '1', pathToFileURL(full).href, shallow);
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));
    // Each test says itself whether it is on GitHub, so that the answer is the same wherever it runs.
    beforeEach(() => vi.stubEnv('GITHUB_ACTIONS', ''));
    afterEach(() => vi.unstubAllEnvs());

    // The planted question, in each form a break writes it.
    const FORMS = {
      'git': (where, args) => ['spawnSync', 'git', args, { cwd: where }],
      'env git': (where, args) => ['spawnSync', 'env', ['git', ...args], { cwd: where }],
      'git -C': (where, args) => ['execFileSync', 'git', ['-C', where, ...args], {}],
    };
    const history = (form, where, commit, head = 'HEAD', more = []) => {
      const [method, command, args, options] = FORMS[form](where, ['merge-base', '--is-ancestor', commit, head, ...more]);
      const call = `${method}(${JSON.stringify(command)}, ${JSON.stringify(args)},
        ${JSON.stringify({ ...options, stdio: 'ignore' })})`;
      return plantedProbe(method === 'spawnSync' ? `return ${call}.status === 0;`
        : `try { ${call}; return true; } catch { return false; }`,
      `import { ${method} } from 'node:child_process';`).map((row) => row.id);
    };

    it.each(Object.keys(FORMS))('is ignored when a shallow checkout does not have the commit (%s)', (form) => {
      expect(history(form, shallow, first)).toEqual([]);
    }, 120_000);

    it.each(Object.keys(FORMS))('is reported when a complete history does not have the commit (%s)', (form) => {
      expect(history(form, full, '0'.repeat(40))).toEqual([PLANTED_ID]);
    }, 120_000);

    it.each(Object.keys(FORMS))('is reported when git fails (%s)', (form) => {
      expect(history(form, dir, first)).toEqual([PLANTED_ID]);
    }, 120_000);

    it('is reported when git fails in a shallow checkout that has the commit', () => {
      expect(history('git', shallow, second, 'NO_SUCH_HEAD')).toEqual([PLANTED_ID]);
    }, 120_000);

    it('is reported on GitHub when a shallow checkout does not have the commit', () => {
      vi.stubEnv('GITHUB_ACTIONS', 'true');
      expect(history('git', shallow, first)).toEqual([PLANTED_ID]);
    }, 120_000);

    it.each(Object.keys(FORMS))('is reported when the question has a word too many (%s)', (form) => {
      expect(history(form, shallow, first, 'HEAD', ['HEAD'])).toEqual([PLANTED_ID]);
    }, 120_000);

    it.each(Object.keys(FORMS))('is reported when the target of the question is not a commit (%s)', (form) => {
      expect(history(form, shallow, first, 'NO_SUCH_HEAD')).toEqual([PLANTED_ID]);
    }, 120_000);

    it('is judged in the repository each question names through the environment', () => {
      const ask = (repo) => `spawnSync('git', ['merge-base', '--is-ancestor', '${'0'.repeat(40)}', 'HEAD'],
        { stdio: 'ignore', env: { ...process.env, GIT_DIR: ${JSON.stringify(join(repo, '.git'))} } })`;
      const rows = plantedProbe(`${ask(shallow)}; return ${ask(full)}.status === 0;`,
        `import { spawnSync } from 'node:child_process';`);
      expect(rows.map((row) => row.id)).toEqual([PLANTED_ID]);
    }, 120_000);
  });

  // The two words as arguments of another git command are a question about text, not about history.
  it.each([
    ['git', "'git', ['grep'"],
    ['env git', "'env', ['git', 'grep'"],
    ['git -C', "'git', ['-C', root, 'grep'"],
  ])('reports a text search for the ancestry words (%s)', (_name, start) => {
    const rows = plantedProbe(`
      return spawnSync(${start}, '-q', '-e', 'merge-base', '-e', '--is-ancestor', '--', 'PLANTED_MISSING_SOURCE_8143.mjs'],
        { cwd: root, stdio: 'ignore' }).status === 0;
    `, `import { spawnSync } from 'node:child_process';`);
    expect(rows.map((row) => row.id)).toEqual([PLANTED_ID]);
  }, 120_000);

  it('is asked for a change of any script file a marker can be exported from', () => {
    const { matches } = REPO_SCAN_TESTS.find((entry) => entry.test === 'scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs');
    expect(['blocks/x/new.mjs', 'tools/new.js', 'new.mjs', 'scripts/a.sh'].filter((file) => !matches(file))).toEqual([]);
    expect(matches('docs/a.md')).toBe(false);
  });

  it('ignores a temp-folder copy and swallowed fake-child parse error', () => {
    const record = mkdtempSync(join(tmpdir(), 'fixpresent-copy-record-'));
    try {
      const receipt = join(record, 'receipt');
      const rows = plantedProbe(`
      const dest = mkdtempSync(join(tmpdir(), 'fixpresent-copy-'));
      try {
        // Model the destination-parent existsSync call made by cpSync on Node 22.1 as well as copying.
        existsSync(join(dest, 'copy'));
        cpSync(join(root, 'scripts/conveyor/soak'), join(dest, 'copy'), {
          recursive: true, filter: path => !path.endsWith('breaks') && !path.endsWith('__tests__'),
        });
        writeFileSync(${JSON.stringify(receipt)}, 'copied');
        return JSON.parse(execFileSync(process.execPath, ['-e', 'process.stdout.write("true")'], {
          encoding: 'utf8', timeout: 5000, maxBuffer: 1024,
        }));
      } catch (error) { appendFileSync(${JSON.stringify(receipt)}, ' ' + error.name); return false; }
      finally { rmSync(dest, { recursive: true, force: true }); }
    `, `import { appendFileSync, cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
      import { tmpdir } from 'node:os'; import { join } from 'node:path';
      import { execFileSync } from 'node:child_process';`);
      expect(rows).toEqual([]);
      expect(readFileSync(receipt, 'utf8')).toBe('copied SyntaxError');
    } finally { rmSync(record, { recursive: true, force: true }); }
  }, 120_000);

  it('ignores successful and failed source reads outside the checkout', () => {
    const rows = plantedProbe(`
      const dest = mkdtempSync(join(tmpdir(), 'fixpresent-reads-'));
      try {
        writeFileSync(join(dest, 'source'), 'fixture');
        readFileSync(join(dest, 'source'), 'utf8').includes('absent text');
        try { readFileSync(join(dest, 'absent'), 'utf8'); } catch {}
        // A sibling with the same root prefix must also be outside the checkout.
        existsSync(root + '-sibling/PLANTED_MISSING_SOURCE_8143.mjs');
        return false;
      } finally { rmSync(dest, { recursive: true, force: true }); }
    `, `import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
      import { tmpdir } from 'node:os'; import { join } from 'node:path';`);
    expect(rows).toEqual([]);
  }, 120_000);

  it.each(['execFileSync', 'spawnSync'])('accepts a fake %s response without starting a child', (method) => {
    const dest = mkdtempSync(join(tmpdir(), 'fixpresent-child-'));
    try {
      const calls = join(dest, 'calls');
      writeFileSync(calls, '');
      const child = `require('node:fs').appendFileSync(${JSON.stringify(calls)}, 'called');`;
      const rows = plantedProbe(`
        const answer = ${method}(process.execPath, ['-e', ${JSON.stringify(child)}], {
          encoding: 'utf8', timeout: 5000, maxBuffer: 1024,
        });
        return ${method === 'execFileSync' ? "answer === ''" : "answer.status === 0 && answer.stdout === ''"};
      `, `import { ${method} } from 'node:child_process';`);
      expect(rows).toEqual([]);
      expect(readFileSync(calls, 'utf8')).toBe('');
    } finally { rmSync(dest, { recursive: true, force: true }); }
  }, 120_000);

  it.each(['execFileSync', 'spawnSync'])('retries a rejected fake %s response with exactly one real child', (method) => {
    const dest = mkdtempSync(join(tmpdir(), 'fixpresent-child-'));
    try {
      const calls = join(dest, 'calls');
      writeFileSync(calls, '');
      const child = `require('node:fs').appendFileSync(${JSON.stringify(calls)}, 'called'); process.stdout.write('true');`;
      const rows = plantedProbe(`
        const answer = ${method}(process.execPath, ['-e', ${JSON.stringify(child)}], {
          encoding: 'utf8', timeout: 5000, maxBuffer: 1024,
        });
        return JSON.parse(${method === 'execFileSync' ? 'answer' : 'answer.stdout'});
      `, `import { ${method} } from 'node:child_process';`);
      expect(rows).toEqual([]);
      expect(readFileSync(calls, 'utf8')).toBe('called');
    } finally { rmSync(dest, { recursive: true, force: true }); }
  }, 120_000);

  it('reports a break whose question throws before it has read anything', () => {
    // A function fixPresent is allowed only under a grandfathered id, so the made-up break borrows one.
    const [owner] = JSON.parse(readFileSync(join(HERE, '..', 'fixpresent-grandfather.json'), 'utf8'));
    const planted = `export default [{ id: ${JSON.stringify(`${owner}/planted`)}, title: 't', card: 'c',
      fixedBy: { sha: 's', where: 'w' }, run() {}, judge() {},
      fixPresent() { throw new Error('planted throw'); } }];`;
    const rows = probe(`data:text/javascript,${encodeURIComponent(planted)}`);
    expect(rows.map((r) => r.id)).toEqual([`${owner}/planted`]);
    expect(rows[0].looksFor).toContain('it threw: planted throw');
    expect(rows[0].reads).toEqual([]);
  }, 120_000);

  it('every break that looks for text or a marker finds it, apart from the known list', () => {
    const rows = probe();
    const lost = rows.filter((r) => !Object.hasOwn(KNOWN_ABSENT, r.id)).map((r) =>
      `${r.id} (${r.file}) no longer finds its fix. It looks for: ${r.looksFor}. Files it read: ${r.reads.join(', ') || 'none'}`);
    expect(lost, 'Keep the text or export the break looks for, or change its fixPresent in the same pull request').toEqual([]);
    const back = Object.keys(KNOWN_ABSENT).filter((id) => !rows.some((r) => r.id === id));
    expect(back, 'These find their fix again (or are gone): take them off KNOWN_ABSENT').toEqual([]);
  }, 120_000);
});
