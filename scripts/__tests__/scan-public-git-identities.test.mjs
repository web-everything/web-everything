// @vitest-environment node
import { afterEach, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { findRawPushes } from '../lib/push-gate-lint.mjs';
import allowlist from '../push-gate-allowlist.json';

const scanner = fileURLToPath(new URL('../scan-public-git-identities.mjs', import.meta.url));
const secret = 'fixture@example.invalid', clean = 'clean@example.invalid';
const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

it('historical-scan-symlink-cli-runs-and-refuses', () => {
  const f = fixture(), link = join(f.dir, 'scanner.mjs');
  symlinkSync(scanner, link);
  const run = args => spawnSync(process.execPath, [link, ...args],
    { env: hostileGitEnv(f), encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
  result(f, run([]), 2, 'invalid-arguments');
  result(f, run(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/missing']), 3, 'missing-ref');
  f.ref(f.commit({ author: secret }));
  expect(result(f, run(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'])).counts.author).toBe(1);
});

it('historical-scan-scale-batches-real-multicommit-history', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const f = fixture();
  // fast-import creates a real linear graph in one fixture-building subprocess.
  const history = Array.from({ length: 2048 }, (_, i) =>
    `commit refs/heads/main\nmark :${i + 1}\ncommitter ${f.identity(clean)}\ndata 7\nfixture\n${i ? `from :${i}\n` : ''}\n`).join('');
  f.git(['fast-import', '--quiet'], history);
  const calls = [];
  const scanned = scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'], {
    env: hostileGitEnv(f), spawnSync: (command, args, options) => {
      calls.push(args); return spawnSync(command, args, options);
    },
  });
  expect(scanned.status).toBe(0); expect(scanned.output.counts.commits).toBe(2048);
  expect(calls.filter(args => args[2] === 'cat-file').length).toBeLessThanOrEqual(4);
  expect(calls.length).toBeLessThanOrEqual(10);
}, 20_000);

it('historical-scan-sha256-batched-history', () => {
  const f = fixture('sha256'), root = f.commit({ author: secret });
  f.ref(f.commit({ parents: [root], committer: secret }));
  const data = result(f, f.scan());
  expect(data.refs[0].oid).toHaveLength(64);
  expect(data.counts).toEqual({ commits: 2, matchingCommits: 2, author: 1, committer: 1, coauthor: 0 });
});

// Mutate subprocess evidence, never the scanner's guards. All unrelated Git calls remain real.
async function alteredScan(f, alter, now = () => 0) {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  return scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'], {
    env: f.env, now, spawnSync: (command, args, options) => {
      const replacement = alter(args, options);
      return replacement ?? spawnSync(command, args, options);
    },
  });
}
const refused = (data, error) => expect(data).toEqual({ status: 3, output: { version: 1, complete: false, error } });

it.each([
  ['nul', raw => Buffer.from(raw + '\0')],
  ['utf8', raw => Buffer.concat([Buffer.from(raw), Buffer.from([0xff])])],
  ['missing-tree', raw => Buffer.from(raw.replace(/^tree .*\n/, ''))],
  ['duplicate-tree', raw => Buffer.from(`tree ${'1'.repeat(40)}\n${raw}`)],
  ['parent-length', raw => Buffer.from(raw.replace('\nauthor ', `\nparent ${'1'.repeat(64)}\nauthor `))],
  ['timestamp-high', raw => Buffer.from(raw.replaceAll('1795867200', '9223372036854775808'))],
  ['timestamp-low', raw => Buffer.from(raw.replaceAll('1795867200', '-9223372036854775809'))],
])('historical-scan-refuses-raw-commit-%s', async (_name, mutate) => {
  const f = fixture(), oid = f.commit(); f.ref(oid);
  const raw = f.git(['cat-file', 'commit', oid]) + '\n', data = mutate(raw);
  refused(await alteredScan(f, args => {
    if (args[2] !== 'cat-file') return;
    const header = `${oid} commit ${data.length}\n`;
    return { status: 0, stdout: args[3] === '--batch-check' ? Buffer.from(header)
      : Buffer.concat([Buffer.from(header), data, Buffer.from('\n')]) };
  }), 'invalid-commit');
});
it('historical-scan-refuses-batch-size-mismatch', async () => {
  const f = fixture(), oid = f.commit(); f.ref(oid);
  const raw = f.git(['cat-file', 'commit', oid]) + '\n';
  refused(await alteredScan(f, args => args[2] === 'cat-file' && args[3] === '--batch'
    ? { status: 0, stdout: Buffer.from(`${oid} commit ${Buffer.byteLength(raw) + 1}\n${raw}\n`) } : undefined), 'incomplete-graph');
});
it('historical-scan-non-commit-parent-is-invalid-commit', async () => {
  const f = fixture(), parent = f.commit(), tip = f.commit({ parents: [parent] }); f.ref(tip);
  refused(await alteredScan(f, (args, options) => {
    if (args[2] !== 'cat-file') return;
    const r = spawnSync('git', args, options);
    return { ...r, stdout: Buffer.from(r.stdout.toString().replaceAll(`${parent} commit `, `${parent} blob `)) };
  }), 'invalid-commit');
});
it('historical-scan-final-deadline-discards-complete-matches', async () => {
  const f = fixture(); f.ref(f.commit({ author: secret })); let expired = false;
  refused(await alteredScan(f, (args, options) => {
    if (args[2] !== 'cat-file' || args[3] !== '--batch') return;
    const r = spawnSync('git', args, options); expired = true; return r;
  }, () => expired ? 60_001 : 0), 'operational-error');
});
it('historical-scan-graft-lstat-non-enoent-refuses', async () => {
  const f = fixture(); f.ref(f.commit()); const file = join(f.dir, 'regular'); writeFileSync(file, 'x');
  refused(await alteredScan(f, args => args[3] === '--path-format=absolute'
    ? { status: 0, stdout: Buffer.from(`${file}/grafts\n`) } : undefined), 'operational-error');
});
it.each(['signal', 'stdout-cap'])('historical-scan-subprocess-%s-refuses', async kind => {
  const f = fixture(); f.ref(f.commit());
  // check-ref-format's successful stdout is otherwise ignored: later parsing must
  // not accidentally defend the signal or capture guard under mutation.
  refused(await alteredScan(f, args => args[2] !== 'check-ref-format' ? undefined : kind === 'signal'
    ? { status: 0, signal: 'SIGTERM', stdout: Buffer.alloc(0) }
    : { status: 0, stdout: Buffer.alloc(1024 * 1024 + 1, 32) }), 'operational-error');
});
it('historical-scan-check-ref-format-refusal-is-authoritative', async () => {
  const f = fixture(); f.ref(f.commit());
  expect(await alteredScan(f, args => args[2] === 'check-ref-format'
    ? { status: 1, stdout: Buffer.alloc(0) } : undefined)).toEqual({ status: 2,
    output: { version: 1, complete: false, error: 'invalid-arguments' } });
});
it('historical-scan-ref-character-filter-precedes-subprocesses', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const f = fixture(); let calls = 0;
  const data = scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/a\u2028b'], {
    spawnSync: () => { calls++; return { status: 0, stdout: Buffer.alloc(0) }; },
  });
  expect(data.status).toBe(2); expect(data.output.error).toBe('invalid-arguments'); expect(calls).toBe(0);
});

it.each(['non-file', 'stat-size', 'read-size'])('historical-scan-policy-isolated-%s-guard', kind => {
  const f = fixture(); f.ref(f.commit());
  if (kind === 'read-size') writeFileSync(f.policy, JSON.stringify([secret]) + ' '.repeat(64 * 1024));
  // Isolate each guard from overlapping JSON/size refusals using a real valid policy.
  const source = `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const original = fs.fstatSync;
    fs.fstatSync = fd => {
      const stat = original(fd);
      ${kind === 'non-file' ? 'stat.isFile = () => false;' : `stat.size = ${kind === 'stat-size' ? '65537' : '0'};`}
      return stat;
    };
    syncBuiltinESMExports();
    const { scanPublicGitIdentities } = await import(${JSON.stringify(new URL('../scan-public-git-identities.mjs', import.meta.url).href)});
    const { status, output } = scanPublicGitIdentities(process.argv.slice(1));
    process.stdout.write(JSON.stringify(output) + '\\n'); process.exitCode = status;
  `;
  result(f, spawnSync(process.execPath, ['--input-type=module', '--eval', source, '--',
    '--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'],
  { env: f.env, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 }), 2, 'invalid-policy');
});

it('historical-scan-batch-packing-preserves-byte-bound-and-all-matches', async () => {
  const f = fixture(), root = f.commit({ author: secret, message: 'é'.repeat(300_000) });
  f.ref(f.commit({ parents: [root], author: secret, message: 'é'.repeat(300_000) }));
  let batches = 0;
  const data = await alteredScan(f, (args, options) => {
    if (args[2] !== 'cat-file' || args[3] !== '--batch') return;
    batches++; expect(options.input.trim().split('\n')).toHaveLength(1);
    expect(options.maxBuffer).toBe(1024 * 1024);
  });
  expect(data.status).toBe(0); expect(data.output.counts.author).toBe(2); expect(batches).toBe(2);
});
it.each(['no-newline', 'duplicate', 'malformed', 'omitted-parent'])(
  'historical-scan-incomplete-enumeration-%s-refuses', async kind => {
    const f = fixture(), root = f.commit(), tip = f.commit({ parents: [root] }); f.ref(tip);
    const output = { 'no-newline': tip, duplicate: `${tip}\n${tip}\n`, malformed: 'bad-oid\n', 'omitted-parent': `${tip}\n` }[kind];
    refused(await alteredScan(f, args => args[2] === 'rev-list'
      ? { status: 0, stdout: Buffer.from(output) } : undefined), 'incomplete-graph');
  });
it.each(['truncated', 'wrong-oid', 'unsafe-size', 'oversize', 'extra-line'])(
  'historical-scan-batch-size-evidence-%s-refuses', async kind => {
    const f = fixture(), oid = f.commit(); f.ref(oid);
    const output = { truncated: `${oid} commit 1`, 'wrong-oid': `${'0'.repeat(40)} commit 1\n`,
      'unsafe-size': `${oid} commit 9999999999999999999999\n`, oversize: `${oid} commit 1048576\n`,
      'extra-line': `${oid} commit 1\n${oid} commit 1\n` }[kind];
    refused(await alteredScan(f, args => args[2] === 'cat-file' && args[3] === '--batch-check'
      ? { status: 0, stdout: Buffer.from(output) } : undefined),
    ['unsafe-size', 'oversize'].includes(kind) ? 'operational-error' : 'incomplete-graph');
  });
it.each(['missing', 'trailing-bytes', 'missing-terminator'])(
  'historical-scan-batch-content-%s-refuses', async kind => {
    const f = fixture(), oid = f.commit(); f.ref(oid);
    refused(await alteredScan(f, (args, options) => {
      if (args[2] !== 'cat-file' || args[3] !== '--batch') return;
      const r = spawnSync('git', args, options);
      return { ...r, stdout: kind === 'missing' ? Buffer.from(`${oid} missing\n`)
        : kind === 'trailing-bytes' ? Buffer.concat([r.stdout, Buffer.from('x')]) : r.stdout.subarray(0, -1) };
    }), 'incomplete-graph');
  });

// Scanner children always receive hostile ambient Git settings; fixture-building Git stays isolated.
function hostileGitEnv(f, decoyRepo = join(f.dir, 'ambient-repo')) {
  const config = join(f.dir, 'ambient-config');
  writeFileSync(config, '[core]\n\trepositoryFormatVersion = 999\n');
  return { ...f.env,
    GIT_DIR: join(decoyRepo, '.git'), GIT_COMMON_DIR: join(decoyRepo, '.git'),
    GIT_WORK_TREE: decoyRepo, GIT_INDEX_FILE: join(decoyRepo, '.git', 'index'),
    GIT_OBJECT_DIRECTORY: join(decoyRepo, '.git', 'objects'),
    GIT_ALTERNATE_OBJECT_DIRECTORIES: join(decoyRepo, '.git', 'objects'),
    GIT_CONFIG: config, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_SYSTEM: config, GIT_CONFIG_NOSYSTEM: '0',
    GIT_CONFIG_PARAMETERS: "'core.repositoryFormatVersion=999'",
    GIT_CONFIG_COUNT: '4', GIT_CONFIG_KEY_0: 'protocol.allow', GIT_CONFIG_VALUE_0: 'always',
    GIT_CONFIG_KEY_1: 'core.commitGraph', GIT_CONFIG_VALUE_1: 'true',
    GIT_CONFIG_KEY_2: 'gc.auto', GIT_CONFIG_VALUE_2: '256',
    GIT_CONFIG_KEY_3: 'core.repositoryFormatVersion', GIT_CONFIG_VALUE_3: '999' };
}

function fixture(objectFormat = 'sha1') {
  const dir = mkdtempSync(join(tmpdir(), 'identity-scan-'));
  roots.push(dir);
  const repo = join(dir, 'repo'), policy = join(dir, 'private-policy.json');
  mkdirSync(repo); mkdirSync(join(dir, 'home')); mkdirSync(join(dir, 'hooks'));
  const env = { PATH: process.env.PATH, HOME: join(dir, 'home'), TMPDIR: dir, LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'absent-global'),
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: clean, GIT_COMMITTER_NAME: 'Clean',
    GIT_COMMITTER_EMAIL: clean, GIT_AUTHOR_DATE: '2026-11-28T12:00:00Z', GIT_COMMITTER_DATE: '2026-11-28T12:00:00Z' };
  const git = (args, input) => {
    const r = spawnSync('git', args, { cwd: repo, env, input, encoding: 'utf8', timeout: 10_000, maxBuffer: 16 * 1024 * 1024 });
    expect(r.error).toBeUndefined(); expect(r.status, r.stderr).toBe(0);
    return r.stdout.trim();
  };
  git(['init', '-q', '-b', 'main', `--object-format=${objectFormat}`]); git(['config', 'core.hooksPath', join(dir, 'hooks')]);
  writeFileSync(policy, JSON.stringify([secret]));
  const tree = git(['mktree'], '');
  const identity = email => `Fixture <${email}> 1795867200 +0000`;
  const commit = ({ author = clean, committer = clean, parents = [], message = 'fixture', headers } = {}) =>
    git(['hash-object', '-t', 'commit', '--literally', '-w', '--stdin'],
      `tree ${tree}\n${parents.map(p => `parent ${p}\n`).join('')}${headers ?? `author ${identity(author)}\ncommitter ${identity(committer)}`}\n\n${message}\n`);
  const ref = (oid, name = 'refs/heads/main') => git(['update-ref', name, oid]);
  const scan = (args = ['--ref', 'refs/heads/main'], options = {}) => spawnSync(process.execPath,
    [scanner, '--repo', repo, '--policy-file', policy, ...args],
    { cwd: dir, env: hostileGitEnv({ dir, env }), encoding: 'utf8', timeout: 20_000, maxBuffer: 4 * 1024 * 1024, ...options });
  return { dir, repo, policy, env, git, commit, ref, scan, tree, identity };
}
function result(f, r, status = 0, error) {
  expect(r.error).toBeUndefined(); expect(r.status).toBe(status);
  for (const stream of [r.stdout, r.stderr]) {
    for (const value of [secret, clean, f.policy, readFileSync(f.policy, 'utf8')]) if (value) expect(stream).not.toContain(value);
  }
  const data = JSON.parse(r.stdout);
  if (error) expect(data).toEqual({ version: 1, complete: false, error });
  else {
    expect(data.complete).toBe(true);
    expect(data.fieldsCovered).toEqual(['author', 'committer', 'coauthor']);
  }
  expect(r.stderr).toBe('');
  return data;
}
function snapshot(f) {
  const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? files(join(dir, e.name)) : [[join(dir, e.name), readFileSync(join(dir, e.name)).toString('hex')]]);
  return { refs: f.git(['for-each-ref', '--format=%(refname) %(objectname)']),
    objects: f.git(['cat-file', '--batch-all-objects', '--batch-check=%(objectname)']).split('\n').sort(),
    config: f.git(['config', '--local', '--list']).split('\n').sort(), files: files(join(f.repo, '.git')).sort() };
}

// Real temporary Git objects preserve raw comments/scissors; the scan has a fixed clock,
// private environment and explicit cwd, with no host repository or remote dependencies.
function rawMessageFixture() {
  const f = fixture();
  const source = `
    import { spawnSync } from 'node:child_process';
    import { scanPublicGitIdentities } from ${JSON.stringify(new URL('../scan-public-git-identities.mjs', import.meta.url).href)};
    const { status, output } = scanPublicGitIdentities(process.argv.slice(1), {
      now: () => 0, env: process.env,
      spawnSync: (command, args, options) => spawnSync(command, args, { ...options, cwd: process.cwd() }),
    });
    process.stdout.write(JSON.stringify(output) + '\\n');
    process.exitCode = status;
  `;
  return { ...f, scan: () => spawnSync(process.execPath,
    ['--input-type=module', '--eval', source, '--', '--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'],
    { cwd: f.dir, env: hostileGitEnv(f), encoding: 'utf8', timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }) };
}

// Round-4 probes run only against disposable objects with an injected scanner clock,
// environment, cwd and Git port. The parent wall clock enforces a separate hard bound.
function boundedFixture() {
  const f = fixture();
  f.git(['config', 'gc.auto', '0']);
  f.git(['config', 'maintenance.auto', 'false']);
  const source = `
    import { spawnSync } from 'node:child_process';
    import { scanPublicGitIdentities, MAX_CAPTURE_BYTES } from ${JSON.stringify(new URL('../scan-public-git-identities.mjs', import.meta.url).href)};
    const exec = RegExp.prototype.exec;
    let oversizePatterns = 0;
    RegExp.prototype.exec = function(value) {
      if (typeof value === 'string' && Buffer.byteLength(value) > MAX_CAPTURE_BYTES) oversizePatterns++;
      return exec.call(this, value);
    };
    const { status, output } = scanPublicGitIdentities(process.argv.slice(1), {
      now: () => 0, env: process.env,
      spawnSync: (command, args, options) => spawnSync(command, args, { ...options, cwd: process.cwd() }),
    });
    process.stdout.write(JSON.stringify(output) + '\\n');
    if (oversizePatterns) process.stderr.write('oversize-pattern-used\\n');
    process.exitCode = oversizePatterns ? 97 : status;
  `;
  return { ...f, scan: (args = ['--ref', 'refs/heads/main']) => spawnSync(process.execPath,
    ['--input-type=module', '--eval', source, '--', '--repo', f.repo, '--policy-file', f.policy, ...args],
    { cwd: f.dir, env: hostileGitEnv(f), encoding: 'utf8', timeout: 4000, maxBuffer: 4 * 1024 * 1024 }) };
}

it('missing-ref-does-not-resolve-via-dwim', () => {
  const f = boundedFixture(); f.ref(f.commit({ author: secret }), 'refs/heads/refs/heads/main');
  const before = snapshot(f);
  result(f, f.scan(), 3, 'missing-ref');
  expect(snapshot(f)).toEqual(before);
});
it.each(['refs/tags/refs/heads/main', 'refs/remotes/refs/heads/main', 'refs/refs/heads/main'])(
  'ref-shadowed-by-tag-or-other-namespace-is-incomplete: %s', shadow => {
    const f = boundedFixture(); f.ref(f.commit({ author: secret }), shadow);
    result(f, f.scan(), 3, 'missing-ref');
  });
it('ref-must-be-fully-qualified-and-verified-exact', () => {
  const f = boundedFixture(), oid = f.commit({ author: secret }); f.ref(oid);
  for (const ref of ['main', 'heads/main', 'refs/heads/main~0', 'refs/heads/main^{commit}']) {
    result(f, f.scan(['--ref', ref]), 2, 'invalid-arguments');
  }
  // A real full ref is accepted even when other namespaces contain its spelling.
  f.ref(f.commit(), 'refs/tags/refs/heads/main');
  expect(result(f, f.scan()).refs).toEqual([{ ref: '[redacted]', oid }]);
});
it('show-ref-pin-matches-push-gate-lint-and-allowlist', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const file = 'scripts/scan-public-git-identities.mjs', source = scanPublicGitIdentities.toString();
  const entry = allowlist.entries[file];
  expect(entry.sites).toBe(8);
  expect(entry.commands).toContainEqual(['show-ref', '--verify', '--hash', '--']);
  expect(entry.commands).not.toContainEqual(['rev-parse', '--verify', '--quiet', '--end-of-options']);
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(8);
  const changed = source.replace("'show-ref'", "'push'");
  expect(changed).not.toBe(source);
  expect(findRawPushes(changed, file)).toHaveLength(8);
  expect(() => findRawPushes(changed, file, entry.commands)).toThrow(/not pinned/);
});
it('historical-scan-rev-list-pin-matches-bounded-command-and-rejects-flag-drift', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const file = 'scripts/scan-public-git-identities.mjs', source = scanPublicGitIdentities.toString();
  const entry = allowlist.entries[file];
  // The lint normalizes a template interpolation to ${}; keep both literal flags in the pin.
  expect(entry.commands).toContainEqual(['rev-list', '--max-count=${}', '--stdin']);
  expect(entry.commands).not.toContainEqual(['rev-list']);
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);
  const command = "'rev-list', `--max-count=${MAX_COMMITS + 1}`, '--stdin'";
  for (const replacement of [
    "'rev-list', '--stdin'",
    "'rev-list', `--max-count=${MAX_COMMITS + 1}`",
    "'rev-list', `--max-age=${MAX_COMMITS + 1}`, '--stdin'",
    "'rev-list', `--max-count=${MAX_COMMITS + 1}`, '--all'",
  ]) {
    const changed = source.replace(command, replacement);
    expect(changed).not.toBe(source);
    expect(findRawPushes(changed, file)).toHaveLength(entry.sites);
    expect(() => findRawPushes(changed, file, entry.commands)).toThrow(/not pinned/);
  }
});
it.each(['author', 'committer', 'coauthor'])(
  'long-whitespace-run-1mib-commit-finishes-under-the-time-limit-or-fails-closed: %s', field => {
    const f = boundedFixture();
    const value = `Fixture${' '.repeat(1024 * 1024 - 1024)}missing-brackets`;
    const headers = field === 'coauthor' ? undefined
      : `author ${field === 'author' ? `${value} 1795867200 +0000` : f.identity(clean)}\ncommitter ${field === 'committer' ? `${value} 1795867200 +0000` : f.identity(clean)}`;
    f.ref(f.commit({ headers, message: field === 'coauthor' ? `subject\n\nCo-authored-by: ${value}\n\nLater prose` : 'fixture' }));
    const started = performance.now();
    result(f, f.scan(), 3, 'invalid-commit');
    expect(performance.now() - started).toBeLessThan(4000);
  }, 6000);
it.each(['message', 'header'])(
  'oversize-message-fails-closed-without-pattern-matching: %s', field => {
    const f = boundedFixture(), padding = ' '.repeat(1024 * 1024 + 1024);
    const oversized = f.commit(field === 'message'
      ? { message: `subject\n\nCo-authored-by: Fixture${padding}missing-brackets` }
      : { headers: `author Fixture${padding}missing-brackets 1795867200 +0000\ncommitter ${f.identity(clean)}` });
    f.ref(f.commit({ author: secret, parents: [oversized] }));
    const started = performance.now();
    result(f, f.scan(), 3, 'operational-error');
    expect(performance.now() - started).toBeLessThan(4000);
  }, 6000);
it('linear-parser-equals-old-regex-on-a-table-of-normal-identity-shapes', () => {
  const f = boundedFixture();
  // Short, synthetic oracle inputs only; never feed the former pattern large evidence.
  const oldIdentity = /^([^<>\r\n\x00]+?)\s+<([^<>]+)>(?![\s\S])/u;
  const oldEmail = /^[^<>@\s\x00-\x1f\x7f]+@[^<>@\s\x00-\x1f\x7f]+(?![\s\S])/u;
  const shapes = [
    `Fixture <${secret}>`, `First Last\t<${secret}>`, `  Fixture  <${secret}>`,
    `Fixture\u00a0<${secret.toUpperCase()}>`, `Fïxture <${clean}>`,
    `Fixture<${secret}>`, `<${secret}>`, ` \t<${secret}>`, 'Fixture <>',
    'Fixture <two@@example.invalid>', 'Fixture <two @example.invalid>',
    `Fixture <${secret}> trailing`, `Fixture <${secret}> `,
    `Fixture <${secret}><${clean}>`, `Fi>xture <${secret}>`,
    `Fixture <${secret}>\r`, `Fixture <${secret}>\u2028`,
  ];
  for (const value of shapes) {
    const match = oldIdentity.exec(value.endsWith('\r') ? value.slice(0, -1) : value);
    const valid = !!(match && match[1].trim() && oldEmail.test(match[2]));
    const oid = f.commit({ message: `subject\n\nCo-authored-by: ${value}` }); f.ref(oid);
    const data = result(f, f.scan(), valid ? 0 : 3, valid ? undefined : 'invalid-commit');
    if (valid) expect(data.matches).toEqual(match[2].toLowerCase() === secret ? [{ oid, fields: ['coauthor'] }] : []);
  }
}, 15_000);

it('coauthor-trailer-before-blank-and-comments-is-found', () => {
  const f = rawMessageFixture();
  const oid = f.commit({ message: `subject\n\nCo-authored-by: Fixture <${secret}>\n\n# retained comment\n# another comment` });
  f.ref(oid);
  expect(result(f, f.scan()).matches).toEqual([{ oid, fields: ['coauthor'] }]);
});
it('coauthor-trailer-before-scissors-section-is-found', () => {
  const f = rawMessageFixture();
  const oid = f.commit({ message: `subject\n\nCo-authored-by: Fixture <${secret}>\n\n# ------------------------ >8 ------------------------\n# retained scissors section` });
  f.ref(oid);
  const before = snapshot(f), data = result(f, f.scan());
  expect(snapshot(f)).toEqual(before);
  expect(data.matches).toEqual([{ oid, fields: ['coauthor'] }]);
  expect(data.counts).toEqual({ commits: 1, matchingCommits: 1, author: 0, committer: 0, coauthor: 1 });
});
it('coauthor-trailer-in-middle-paragraph-is-found', () => {
  const f = rawMessageFixture();
  const oid = f.commit({ message: `subject\n\nEarlier prose\n\nCo-authored-by: Fixture <${secret}>\n\nLater prose` });
  f.ref(oid);
  expect(result(f, f.scan()).matches).toEqual([{ oid, fields: ['coauthor'] }]);
});
it('coauthor-key-case-variants-are-found', () => {
  const f = rawMessageFixture();
  for (const key of ['co-authored-by', 'CO-AUTHORED-BY', 'cO-aUtHoReD-bY', ' Co-authored-by', '\tCo-authored-by', ' \tCO-AUTHORED-BY \t']) {
    const oid = f.commit({ message: `subject\n\n${key}: Fixture <${secret}>` }); f.ref(oid);
    expect(result(f, f.scan()).matches).toEqual([{ oid, fields: ['coauthor'] }]);
  }
});
it('scanner-is-superset-of-git-interpret-trailers-parse', () => {
  const f = rawMessageFixture();
  const trailer = `Co-authored-by: Fixture <${secret}>`;
  const shapes = [
    `subject\n\n${trailer}`,
    `subject\n\n${trailer}\n\n# retained comment`,
    `subject\n\n${trailer}\n\n# ------------------------ >8 ------------------------\n# scissors`,
    `subject\n\n${trailer}\n\nLater prose`,
    `subject\n\n${trailer.replace('Co-authored-by', 'CO-AUTHORED-BY')}`,
    `subject\n\n${trailer}\n---\npatch prose\n\nmore prose`,
    `subject\n\n${trailer}\n${trailer}\nSigned-off-by: Clean <${clean}>`,
    `subject\r\n\r\n${trailer}\r\n`,
    `subject\n\nSome prose\n${trailer}\nSigned-off-by: Clean <${clean}>`,
    `subject\n\n# ------------------------ >8 ------------------------\n# retained comment\n${trailer}`,
    `subject\n\n---\npatch prose\n${trailer}`,
  ];
  let reportedByGit = 0;
  for (const message of shapes) {
    const oid = f.commit({ message }); f.ref(oid);
    // Feed the stored message to Git's literal read-only oracle, never production.
    const raw = f.git(['cat-file', 'commit', oid]);
    const parsed = f.git(['interpret-trailers', '--parse'], raw.slice(raw.indexOf('\n\n') + 2));
    const identities = [...parsed.matchAll(/^co-authored-by[ \t]*:[ \t]*[^<>]+<([^<>]+)>$/gim)]
      .map(match => match[1].toLowerCase());
    const data = result(f, f.scan());
    for (const email of identities) {
      expect(email).toBe(secret);
      expect(data.matches).toContainEqual({ oid, fields: ['coauthor'] });
      reportedByGit++;
    }
    // Widen beyond Git's trailer heuristic for every keyed raw-message shape.
    expect(data.matches).toEqual([{ oid, fields: ['coauthor'] }]);
  }
  expect(reportedByGit).toBeGreaterThanOrEqual(6);
});
it('non-trailer-prose-mentioning-an-address-is-still-not-a-coauthor-match-unless-it-has-the-key', () => {
  const f = rawMessageFixture();
  const prose = `subject\n\nDiscuss Fixture <${secret}> in prose.\nMention Co-authored-by: Fixture <${secret}> inline.\nNot-Co-authored-by: Fixture <${secret}>`;
  const oid = f.commit({ message: prose }); f.ref(oid);
  const data = result(f, f.scan());
  expect(data.matches).toEqual([]);
  expect(data.counts.coauthor).toBe(0);
  const keyed = f.commit({ message: `${prose}\n\nCo-authored-by: Fixture <${secret}>\n\nLater prose` }); f.ref(keyed);
  expect(result(f, f.scan()).matches).toEqual([{ oid: keyed, fields: ['coauthor'] }]);
});
it.each([
  'Co-authored-by: malformed identity\n\n# retained comment',
  'Co-authored-by: malformed identity\n\n# ------------------------ >8 ------------------------',
  'Co-authored-by: malformed identity\n\nLater prose',
  '\tCO-AUTHORED-BY : malformed identity',
  `Co-authored-by: Fixture <${secret}>\n continuation\n\nLater prose`,
  `# ------------------------ >8 ------------------------\nCo-authored-by: Fixture <${secret}>\n\tcontinuation`,
  `Co-authored-by: Fixture <${secret}>\rhidden\n\nLater prose`,
  `Co-authored-by: Fixture <${secret}>\u2028hidden\n\nLater prose`,
  `Co-authored-by: Fixture <${secret}>\u2029hidden\n\nLater prose`,
])('coauthor-outside-final-paragraph-invalid-identity-or-continuation-refuses: %#', message => {
  const f = rawMessageFixture(); f.ref(f.commit({ message: `subject\n\n${message}` }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it('coauthor-blank-lines-reset-continuations-and-indented-keys-remain-identities', () => {
  const f = rawMessageFixture();
  const oid = f.commit({ message: `subject\n\nCo-authored-by: Fixture <${secret}>\n\tCo-authored-by: Fixture <${secret}>\n \t\n indented prose\n\nLater prose` }); f.ref(oid);
  const data = result(f, f.scan());
  expect(data.matches).toEqual([{ oid, fields: ['coauthor'] }]);
  expect(data.counts.coauthor).toBe(1);
});

it('historical-scan-complete-no-match', () => {
  const f = fixture(); f.ref(f.commit());
  const data = result(f, f.scan());
  expect(data.matches).toEqual([]);
  expect(data.counts).toEqual({ commits: 1, matchingCommits: 0, author: 0, committer: 0, coauthor: 0 });
});
it('historical-scan-ignores-ambient-git-selectors-and-config', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const f = fixture(), decoy = fixture();
  const root = f.commit({ author: secret }), tip = f.commit({ parents: [root], committer: secret });
  f.ref(tip);
  const decoyTip = decoy.commit({ message: 'unrelated clean decoy' }); decoy.ref(decoyTip);
  expect(decoyTip).not.toBe(tip);
  const expected = result(f, f.scan(['--ref', 'refs/heads/main'], { env: f.env }));
  const hostile = hostileGitEnv(f, decoy.repo);
  const before = snapshot(f), decoyBefore = snapshot(decoy);
  expect(result(f, f.scan(['--ref', 'refs/heads/main'], { env: hostile }))).toEqual(expected);
  let calls = 0;
  const scanned = scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'], {
    env: hostile, now: () => 0,
    spawnSync: (command, args, options) => {
      calls++;
      // Pin every Git call's full environment, including the low-impact config guards.
      expect(options.env).toEqual({ PATH: f.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_SYSTEM: devNull, GIT_NO_REPLACE_OBJECTS: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0',
        GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: 'protocol.allow', GIT_CONFIG_VALUE_0: 'never',
        GIT_CONFIG_KEY_1: 'core.commitGraph', GIT_CONFIG_VALUE_1: 'false',
        GIT_CONFIG_KEY_2: 'gc.auto', GIT_CONFIG_VALUE_2: '0' });
      return spawnSync(command, args, { ...options, cwd: f.dir });
    },
  });
  expect(calls).toBe(8);
  expect(scanned.status).toBe(0); expect(scanned.output).toEqual(expected);
  expect(scanned.output.refs).toEqual([{ ref: '[redacted]', oid: tip }]);
  expect(scanned.output.matches).toEqual([
    { oid: root, fields: ['author'] }, { oid: tip, fields: ['committer'] },
  ].sort((a, b) => a.oid.localeCompare(b.oid)));
  expect(scanned.output.counts.commits).toBe(2);
  expect(snapshot(f)).toEqual(before); expect(snapshot(decoy)).toEqual(decoyBefore);
});
it('historical-scan-ambient-alternate-objects-cannot-mask-missing-parent', () => {
  const f = fixture(), decoy = fixture(), root = f.commit({ author: secret });
  f.ref(f.commit({ parents: [root] }));
  expect(decoy.commit({ author: secret })).toBe(root);
  decoy.ref(decoy.commit({ message: 'unrelated clean decoy' }));
  rmSync(join(f.repo, '.git', 'objects', root.slice(0, 2), root.slice(2)));
  result(f, f.scan(['--ref', 'refs/heads/main'], {
    env: { ...f.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: join(decoy.repo, '.git', 'objects') },
  }), 3, 'incomplete-graph');
});
it.each(['tagger', 'mergetag', 'Signed-off-by'])(
  'historical-scan-fields-covered-excludes-%s', field => {
    const f = fixture(), target = f.commit();
    const tag = `object ${target}\ntype commit\ntag fixture\ntagger ${f.identity(secret)}\n\nfixture tag\n`;
    let oid = target, ref = 'refs/heads/main';
    if (field === 'tagger') {
      const tagOid = f.git(['hash-object', '-t', 'tag', '-w', '--stdin'], tag);
      ref = 'refs/tags/fixture'; f.ref(tagOid, ref);
    } else {
      oid = field === 'mergetag' ? f.commit({ parents: [target],
        headers: `author ${f.identity(clean)}\ncommitter ${f.identity(clean)}\nmergetag ${tag.trimEnd().replaceAll('\n', '\n ')}`,
      }) : f.commit({ message: `subject\n\nSigned-off-by: Fixture <${secret}>` });
      f.ref(oid);
    }
    const data = result(f, f.scan(['--ref', ref]));
    expect(data.fieldsCovered).toEqual(['author', 'committer', 'coauthor']);
    expect(data.refs).toEqual([{ ref: '[redacted]', oid }]);
    expect(data.matches).toEqual([]);
    expect(data.counts).toEqual({ commits: field === 'mergetag' ? 2 : 1,
      matchingCommits: 0, author: 0, committer: 0, coauthor: 0 });
  });
it('historical-scan-complete-matches-disposable-live-proof', () => {
  const f = fixture(); const root = f.commit({ author: secret });
  const tip = f.commit({ parents: [root], committer: secret,
    message: `Co-authored-by: Body <${secret}>\n\nBody paragraph\n\nco-AUTHORED-by: One <${secret}>\nCo-authored-by:Two <${secret}>\nOther: value\n continuation` });
  f.ref(tip);
  const r = f.scan(), data = result(f, r);
  expect(f.scan().stdout).toBe(r.stdout);
  expect(data.refs).toEqual([{ ref: '[redacted]', oid: tip }]);
  expect(data.matches).toEqual([{ oid: root, fields: ['author'] }, { oid: tip, fields: ['committer', 'coauthor'] }].sort((a, b) => a.oid.localeCompare(b.oid)));
  expect(data.counts).toEqual({ commits: 2, matchingCommits: 2, author: 1, committer: 1, coauthor: 1 });
});
it('historical-scan-body-outside-trailer-block', () => {
  const f = fixture(); f.ref(f.commit({ message: `Co-authored-by: Body <${secret}>\n\nJust body text` }));
  expect(result(f, f.scan()).counts.coauthor).toBe(0);
  const oid = f.commit({ message: `Co-authored-by: Body <${secret}>\n\nJust body text\nCo-authored-by: Body <${secret}>\n\nLater prose` });
  f.ref(oid);
  expect(result(f, f.scan()).matches).toEqual([{ oid, fields: ['coauthor'] }]);
});
it('historical-scan-trailers-before-patch-divider-and-with-crlf', () => {
  const f = fixture();
  for (const newline of ['\n', '\r\n']) {
    for (const patch of ['', `${newline}---${newline}patch prose${newline}${newline}more patch prose`]) {
      const message = `subject${newline}${newline}Co-authored-by: Name <${secret}>${newline}${patch}`;
      expect(f.git(['interpret-trailers', '--parse'], message)).toBe(`Co-authored-by: Name <${secret}>`);
      const oid = f.commit({ message }); f.ref(oid);
      const data = result(f, f.scan());
      expect(data.matches).toEqual([{ oid, fields: ['coauthor'] }]);
      expect(data.counts.coauthor).toBe(1);
    }
  }
});
it('historical-scan-trailer-key-whitespace-still-validates-identities', () => {
  const f = fixture();
  const message = `subject\n\nCo-authored-by : Name <${secret}>`;
  expect(f.git(['interpret-trailers', '--parse'], message)).toBe(`Co-authored-by: Name <${secret}>`);
  const oid = f.commit({ message }); f.ref(oid);
  expect(result(f, f.scan()).matches).toEqual([{ oid, fields: ['coauthor'] }]);
  f.ref(f.commit({ message: 'subject\n\nCo-authored-by : malformed identity' }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it('historical-scan-mixed-trailer-paragraph-still-refuses-coauthor-continuations', () => {
  const f = fixture();
  const message = `subject\n\nSome prose\nCo-authored-by: Name <${secret}>\nSigned-off-by: Clean <${clean}>`;
  expect(f.git(['interpret-trailers', '--parse'], message)).toBe(
    `Co-authored-by: Name <${secret}>\nSigned-off-by: Clean <${clean}>`);
  const oid = f.commit({ message }); f.ref(oid);
  expect(result(f, f.scan()).matches).toEqual([{ oid, fields: ['coauthor'] }]);
  f.ref(f.commit({ message: message.replace('\nSigned-off-by:', '\n continuation\nSigned-off-by:') }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it('historical-scan-email-bearing-ref-redacted', () => {
  const f = fixture(), oid = f.commit(), name = `refs/heads/${secret}`; f.ref(oid, name);
  const r = f.scan(['--ref', name]); const data = result(f, r);
  expect(r.stdout + r.stderr).not.toContain(name);
  expect(data.refs).toEqual([{ ref: '[redacted]', oid }]);
});
it('historical-scan-merge-parents', () => {
  const f = fixture(), a = f.commit(), b = f.commit({ author: secret, message: 'second root' });
  f.ref(f.commit({ parents: [a, b] }));
  expect(result(f, f.scan()).counts).toEqual({ commits: 3, matchingCommits: 1, author: 1, committer: 0, coauthor: 0 });
});
it('historical-scan-overlapping-refs', () => {
  const f = fixture(), root = f.commit({ author: secret }), tip = f.commit({ parents: [root] });
  f.ref(root, 'refs/heads/root'); f.ref(tip);
  const data = result(f, f.scan(['--ref', 'refs/heads/main', '--ref', 'refs/heads/root', '--ref', 'refs/heads/main']));
  expect(data.counts.commits).toBe(2); expect(data.counts.author).toBe(1);
  expect(data.refs.map(r => r.oid)).toEqual([root, tip, tip].sort());
});
it('historical-scan-annotated-tag', () => {
  const f = fixture(), oid = f.commit(); f.ref(oid);
  f.git(['tag', '-a', 'fixture', '-m', 'tag', oid]);
  expect(result(f, f.scan(['--ref', 'refs/tags/fixture'])).refs).toEqual([{ ref: '[redacted]', oid }]);
});
it('historical-scan-non-commit-tag', () => {
  const f = fixture(); f.git(['tag', '-a', 'tree', '-m', 'tree', f.tree]);
  result(f, f.scan(['--ref', 'refs/tags/tree']), 3, 'non-commit-ref');
});
it('historical-scan-missing-ref', () => { const f = fixture(); result(f, f.scan(), 3, 'missing-ref'); });
it('historical-scan-missing-object', () => {
  const f = fixture(), root = f.commit({ author: secret }); f.ref(f.commit({ parents: [root] }));
  rmSync(join(f.repo, '.git', 'objects', root.slice(0, 2), root.slice(2)));
  result(f, f.scan(), 3, 'incomplete-graph');
});
it('historical-scan-shallow', () => {
  const f = fixture(), root = f.commit(); f.ref(f.commit({ parents: [root], author: secret }));
  writeFileSync(join(f.repo, '.git', 'shallow'), `${root}\n`);
  result(f, f.scan(), 3, 'incomplete-graph');
});
it('historical-scan-missing-selected-object', () => {
  const f = fixture(), tip = f.commit({ author: secret }); f.ref(tip);
  rmSync(join(f.repo, '.git', 'objects', tip.slice(0, 2), tip.slice(2)));
  result(f, f.scan(), 3, 'incomplete-graph');
});
it.each([
  'Name fixture@example.invalid', '<fixture@example.invalid>', 'Name <>',
  'Name <fixture @example.invalid>', 'Name <fixture@example.invalid> extra',
  'Name <fixture@example.invalid>\n continued', 'Name <one@two@three.invalid>',
])('historical-scan-malformed-commits: coauthor %s', value => {
  const f = fixture(); f.ref(f.commit({ message: `subject\n\nCo-authored-by: ${value}` }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it.each(['author', 'committer'])('historical-scan-malformed-commits: required %s', key => {
  const f = fixture(); f.ref(f.commit({ headers: `author ${f.identity(clean)}\ncommitter ${f.identity(clean)}`.replace(`${key} Fixture`, `${key} `) }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it.each(['author', 'committer'])('historical-scan-duplicate-required-headers: %s', key => {
  const f = fixture(); f.ref(f.commit({ headers: `author ${f.identity(clean)}\ncommitter ${f.identity(clean)}\n${key} ${f.identity(secret)}` }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it.each(['oops +0000', '1234 +2400', '1234 +0060', '1234 0000', '1234 +00:00', '99999999999999999999999999 +0000'])('historical-scan-invalid-timestamp-timezone: %s', date => {
  const f = fixture(); f.ref(f.commit({ headers: `author Fixture <${secret}> ${date}\ncommitter ${f.identity(clean)}` }));
  result(f, f.scan(), 3, 'invalid-commit');
});
it('historical-scan-policy-normalization', () => {
  const f = fixture(); writeFileSync(f.policy, JSON.stringify(['  FIXTURE@EXAMPLE.INVALID  ']));
  f.ref(f.commit({ author: 'FiXtUrE@Example.Invalid' }));
  expect(result(f, f.scan()).counts.author).toBe(1);
});
it('historical-scan-unreadable-policy', () => {
  const f = fixture(); f.ref(f.commit()); rmSync(f.policy); mkdirSync(f.policy);
  const r = f.scan(); expect(r.status).toBe(2); expect(r.stderr).toBe('');
  expect(JSON.parse(r.stdout)).toEqual({ version: 1, complete: false, error: 'invalid-policy' });
  rmSync(f.policy, { recursive: true });
  const missing = f.scan(); expect(missing.status).toBe(2); expect(missing.stdout).toBe(r.stdout); expect(missing.stderr).toBe('');
});
it('historical-scan-policy-fifo-refuses-without-writer', () => {
  const f = fixture(), fifo = join(f.dir, 'policy.fifo');
  const made = spawnSync('mkfifo', [fifo], { env: f.env, encoding: 'utf8', timeout: 1000, maxBuffer: 1024 });
  expect(made.error).toBeUndefined(); expect(made.status, made.stderr).toBe(0);
  // Keep the normal policy regular: result() must never try to read the FIFO itself.
  const scanned = spawnSync(process.execPath,
    [scanner, '--repo', f.repo, '--policy-file', fifo, '--ref', 'refs/heads/main'],
    { cwd: f.dir, env: hostileGitEnv(f), encoding: 'utf8', timeout: 3000, maxBuffer: 4096 });
  result(f, scanned, 2, 'invalid-policy');
  expect(scanned.stdout + scanned.stderr).not.toContain(fifo);
}, 10_000);
it('historical-scan-policy-device-refuses', () => {
  const f = fixture();
  const scanned = spawnSync(process.execPath,
    [scanner, '--repo', f.repo, '--policy-file', devNull, '--ref', 'refs/heads/main'],
    { cwd: f.dir, env: hostileGitEnv(f), encoding: 'utf8', timeout: 3000, maxBuffer: 4096 });
  result(f, scanned, 2, 'invalid-policy');
});
it.each(['', '{}', '[]', '[null]', 'not json', '["x@y.invalid",]'])('historical-scan-invalid-policy: %j', policy => {
  const f = fixture(); writeFileSync(f.policy, policy); result(f, f.scan(), 2, 'invalid-policy');
});
it.each(['no-at', 'a@@b', 'a b@c', '<a@b>', 'a@', '@b', 'a@b\nextra'])('historical-scan-malformed-policy-email: %j', email => {
  const f = fixture(); writeFileSync(f.policy, JSON.stringify([email])); result(f, f.scan(), 2, 'invalid-policy');
});
it.each([[], ['--unknown'], ['--ref'], ['--ref', 'main'], ['--repo', 'relative', '--ref', 'refs/heads/main'],
  ['--policy-file', 'relative', '--ref', 'refs/heads/main'], ['--ref', 'refs/heads/a\n'], ['--ref', 'refs/heads/a..b'],
].map(args => [args]))('historical-scan-invalid-arguments: %j', args => {
  const f = fixture(); result(f, f.scan(args), 2, 'invalid-arguments');
});
it.each(['^', '~1', ':path', '@{0}', '^{commit}'])('historical-scan-revision-expression-rejected: %s', suffix => {
  const f = fixture(); f.ref(f.commit()); result(f, f.scan(['--ref', `refs/heads/main${suffix}`]), 2, 'invalid-arguments');
});
it('historical-scan-mailmap-original-identities', () => {
  const f = fixture(), root = f.commit({ author: secret }); f.ref(f.commit({ parents: [root], author: clean }));
  writeFileSync(join(f.repo, '.mailmap'), `Mapped <${clean}> <${secret}>\nMapped <${secret}> <${clean}>\n`);
  expect(result(f, f.scan()).matches).toEqual([{ oid: root, fields: ['author'] }]);
});
it('historical-scan-output-limit-fails-closed', async () => {
  const { MAX_CAPTURE_BYTES } = await import('../scan-public-git-identities.mjs');
  const f = fixture(), root = f.commit({ message: 'x'.repeat(MAX_CAPTURE_BYTES + 1024) });
  f.ref(f.commit({ author: secret, parents: [root] }));
  result(f, f.scan(), 3, 'operational-error');
});
it('historical-scan-read-only', () => {
  const f = fixture(), root = f.commit({ author: secret }); f.ref(f.commit({ parents: [root] }));
  const before = snapshot(f); result(f, f.scan()); expect(snapshot(f)).toEqual(before);
  result(f, f.scan(['--ref', 'refs/heads/missing']), 3, 'missing-ref'); expect(snapshot(f)).toEqual(before);
  // An executable remote helper records any attempted implicit transport. It cannot reach a network.
  const bin = join(f.dir, 'bin'), marker = join(f.dir, 'transport-attempted'); mkdirSync(bin);
  const helper = join(bin, 'git-remote-fixture');
  writeFileSync(helper, `#!/bin/sh\nprintf attempted > '${marker.replaceAll("'", "'\\''")}'\nexit 1\n`, { mode: 0o755 });
  const probe = spawnSync(helper, [], { cwd: f.dir, env: f.env, encoding: 'utf8', timeout: 1000, maxBuffer: 1024 });
  expect(probe.error).toBeUndefined(); expect(probe.status).toBe(1); expect(readFileSync(marker, 'utf8')).toBe('attempted');
  rmSync(marker);
  f.env.PATH = `${bin}:${f.env.PATH}`;
  f.git(['config', 'remote.origin.url', 'fixture::disposable']); f.git(['config', 'remote.origin.promisor', 'true']);
  f.git(['config', 'remote.origin.partialclonefilter', 'blob:none']);
  rmSync(join(f.repo, '.git', 'objects', root.slice(0, 2), root.slice(2)));
  const missing = snapshot(f); result(f, f.scan(), 3, 'incomplete-graph'); expect(snapshot(f)).toEqual(missing);
  expect(readdirSync(f.dir)).not.toContain(marker.split('/').at(-1));
});
it('historical-scan-graft-rejection', () => {
  const f = fixture(), root = f.commit(); f.ref(f.commit({ parents: [root] }));
  writeFileSync(join(f.repo, '.git', 'info', 'grafts'), `${root}\n`);
  const before = snapshot(f); result(f, f.scan(), 3, 'grafts-present'); expect(snapshot(f)).toEqual(before);
});
it('historical-scan-replacement-objects', () => {
  const f = fixture(), root = f.commit({ author: secret }), replacement = f.commit(); f.ref(root);
  f.git(['replace', root, replacement]); const before = snapshot(f);
  expect(result(f, f.scan()).matches).toEqual([{ oid: root, fields: ['author'] }]); expect(snapshot(f)).toEqual(before);
});
it('historical-scan-admission-rejects-push', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  // Inspect the imported function, not checkout files; the same lint judges this unit and the inventory.
  const source = scanPublicGitIdentities.toString(), file = 'scripts/scan-public-git-identities.mjs';
  const entry = allowlist.entries[file]; expect(entry).toBeDefined();
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);
  const mutated = source.replace("'cat-file'", "'push'"); expect(mutated).not.toBe(source);
  expect(findRawPushes(mutated, file)).toHaveLength(entry.sites);
  expect(() => findRawPushes(mutated, file, entry.commands)).toThrow(/not pinned/);
});
it.each(['timeout', 'throw', 'nonzero', 'malformed'])('historical-scan-operational-failure: %s', async kind => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const f = fixture(); f.ref(f.commit());
  const calls = [];
  const data = scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'], {
    now: () => 0, env: f.env, spawnSync: (command, args, options) => {
      calls.push(args); expect(command).toBe('git'); expect(options.timeout).toBeGreaterThan(0); expect(options.maxBuffer).toBeGreaterThan(0);
      if (kind === 'throw') throw new Error(secret);
      if (kind === 'timeout') return { status: null, error: new Error(secret) };
      if (kind === 'nonzero') return { status: 128, stderr: Buffer.from(secret) };
      return { status: 0, stdout: Buffer.from(secret) };
    },
  });
  expect(data).toEqual({ status: 3, output: { version: 1, complete: false, error: 'operational-error' } });
  expect(calls).toHaveLength(1);
});

it('historical-scan-policy-size-bound', () => {
  const f = fixture(); f.ref(f.commit());
  writeFileSync(f.policy, JSON.stringify([secret]) + ' '.repeat(64 * 1024));
  result(f, f.scan(), 2, 'invalid-policy');
});
it('historical-scan-ref-count-bound', () => {
  const f = fixture(); result(f, f.scan(Array.from({ length: 1025 }, () => ['--ref', 'refs/heads/main']).flat()), 2, 'invalid-arguments');
});
it('historical-scan-total-time-bound', async () => {
  const { scanPublicGitIdentities } = await import('../scan-public-git-identities.mjs');
  const f = fixture(); let calls = 0, ticks = 0;
  const data = scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'], {
    env: f.env, now: () => ticks++ ? 60_001 : 0, spawnSync: () => { calls++; throw new Error('must not run'); },
  });
  expect(calls).toBe(0);
  expect(data).toEqual({ status: 3, output: { version: 1, complete: false, error: 'operational-error' } });
});
it('historical-scan-commit-count-bound-refuses-before-reading-objects', async () => {
  const { scanPublicGitIdentities, MAX_COMMITS } = await import('../scan-public-git-identities.mjs');
  const f = fixture(); let objectCalls = 0;
  const oid = n => n.toString(16).padStart(40, '0');
  const data = scanPublicGitIdentities(['--repo', f.repo, '--policy-file', f.policy, '--ref', 'refs/heads/main'], {
    env: f.env, now: () => 0,
    spawnSync: (_command, args) => {
      let output = '';
      if (args[3] === '--is-shallow-repository') output = 'false\n';
      else if (args[3] === '--path-format=absolute') output = `${join(f.repo, '.git', 'info', 'grafts')}\n`;
      else if (args[2] === 'show-ref') output = `${oid(1)}\n`;
      else if (args[2] === 'rev-parse') output = `${oid(1)}\n`;
      else if (args[2] === 'rev-list') output = Array.from({ length: MAX_COMMITS + 1 }, (_, i) => `${oid(i + 1)}\n`).join('');
      else if (args[2] === 'cat-file') objectCalls++;
      return { status: 0, stdout: Buffer.from(output) };
    },
  });
  expect(objectCalls).toBe(0);
  expect(data).toEqual({ status: 3, output: { version: 1, complete: false, error: 'operational-error' } });
}, 15_000);
