/**
 * @file scripts/__tests__/rust-scan-secret-scrub-parity.test.mjs
 * @description Cross-language differential proof for #3417's second Rust port: `scripts/rust-scan`'s
 *   `secret-scrub` subcommand must report the EXACT same findings as `scanPublishSecrets`
 *   (`scripts/check-standards-rules.mjs`, wrapping `scrubPublish` from `scripts/lib/secret-scrub.mjs`) over
 *   the same real file tree — a real `cargo build` and a real spawned binary (#3264 mechanics qualifier).
 *   Requires `cargo` on PATH; skips (not silently passes) if absent.
 *
 * Also pins the one deliberate semantic gap: JS's `CRED_LABEL` regex ends with a backreference (`\1`,
 * requiring the value be followed by the SAME quote that opened it) that the Rust `regex` crate cannot
 * express, so the port replicates it with a manual post-match check (`scripts/rust-scan/src/secret_scrub.rs`).
 * The mismatched-quote fixture below proves that replication holds through the real spawned binary, not just
 * the Rust crate's own unit test.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pemHeader, ghTokenDigits, awsDigits } from './fixtures/sample-strings.mjs';
import { scanPublishSecrets } from '../check-standards-rules.mjs';
import { scrubPublish } from '../lib/secret-scrub.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const CRATE = join(ROOT, 'scripts', 'rust-scan');
const BIN = join(CRATE, 'target', 'release', 'we-scan');

const hasCargo = spawnSync('cargo', ['--version'], { stdio: 'ignore' }).status === 0;

function normalize(findings) {
  return findings
    .map((f) => `${f.file}::${[...f.reasons].sort().join('|')}`)
    .sort();
}

function runRust(root, extraArgs = [], env = undefined) {
  const out = execFileSync(BIN, ['secret-scrub', `--root=${root}`, ...extraArgs], {
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : undefined,
  });
  return JSON.parse(out);
}

function readDocs(root, labels) {
  const docs = [];
  for (const label of labels) {
    const dir = join(root, label);
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.md')))
      docs.push({ file: `${label}/${f}`, content: readFileSync(join(dir, f), 'utf8') });
  }
  return docs;
}

describe.skipIf(!hasCargo)('we-scan secret-scrub — cross-language parity with the JS reference (#3417)', () => {
  beforeAll(() => {
    execFileSync('cargo', ['build', '--release'], { cwd: CRATE, stdio: 'inherit' });
  }, 180_000);

  it('reason order matches scrubPublish per file (unsorted)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-scan-secret-order-'));
    try {
      mkdirSync(join(dir, 'backlog'));
      mkdirSync(join(dir, 'agent-memory-src'));
      const allFamilies = [
        pemHeader(),
        ['s', 'k-', 'A'.repeat(16)].join(''),
        ghTokenDigits(),
        ['github', '_pat_', 'A'.repeat(40)].join(''),
        ['xo', 'xb-', 'SYNTHETIC-NOTREAL'].join(''),
        awsDigits(),
        ['AI', 'za', 'A'.repeat(30)].join(''),
        ['ey', 'J', 'A'.repeat(10), '.', 'B'.repeat(10), '.', 'C'.repeat(6)].join(''),
        ['https://admin:', 'hunter2', 'Trombone', String.fromCharCode(64), 'db.internal'].join(''),
        ['token: ', 'hunter2', 'Trombone'].join(''),
        ['n5FQ8vZ2xK7dW1j', 'T6bR3yG9pC0mS4h', 'L8uA5eN2qX7zV1o', 'B6iD3kY9fJ4wP0tM8rH'].join('/'),
        ['Xk7Qz9Rw4Tn2Bv6H', 'y8Jm3Fd5Gs1Lp0Cw'].join(''),
        ['real.person', 'example.org'].join(String.fromCharCode(64)),
        '8.8.8.8',
        '2001:0db8:85a3:0000:8a2e',
      ].reverse().join('\n');
      const reasons = [
        'PEM key/cert block', 'api-key-shaped token (sk-/pk-/rk-)', 'GitHub token (ghp_/gho_/…)',
        'GitHub fine-grained PAT (github_pat_…)', 'Slack token (xox…)', 'AWS access key id (AKIA…)',
        'Google API key (AIza…)', 'JWT (eyJ….….…)', 'URL with inline credentials (user:pass@host)',
        'inline credential (secret-shaped value)', 'long opaque blob (≥40 chars, secret-level entropy)',
        'opaque token (unpronounceable ≥20-char key/secret)', 'email address (personal mailbox)',
        'IPv4 address (public)', 'IPv6 address',
      ];
      // Write out of filename order; sort files only, preserving each detector's reason order.
      writeFileSync(join(dir, 'backlog', '002-all.md'), allFamilies);
      writeFileSync(join(dir, 'backlog', '001-first.md'), '8.8.8.8');
      expect(scrubPublish(allFamilies)).toEqual(reasons);
      const js = scanPublishSecrets(readDocs(dir, ['backlog', 'agent-memory-src']))
        .sort((a, b) => a.file.localeCompare(b.file));
      const rust = JSON.parse(execFileSync(BIN, ['secret-scrub', `--root=${dir}`, '--max-workers=1'], {
        cwd: dir, env: {}, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
      })).sort((a, b) => a.file.localeCompare(b.file));
      expect(js).toEqual([
        { file: 'backlog/001-first.md', reasons: ['IPv4 address (public)'] },
        { file: 'backlog/002-all.md', reasons },
      ]);
      expect(rust).toEqual(js);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('matches over this real repo tree (backlog/ + agent-memory-src/)', () => {
    const js = normalize(scanPublishSecrets(readDocs(ROOT, ['backlog', 'agent-memory-src'])));
    const rust = normalize(runRust(ROOT));
    expect(rust).toEqual(js);
  });

  it('matches over a synthetic fixture covering every detector plus the should-pass cases', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-scan-secret-parity-'));
    const backlog = join(dir, 'backlog');
    const memory = join(dir, 'agent-memory-src');
    mkdirSync(backlog, { recursive: true });
    mkdirSync(memory, { recursive: true });

    const files = {
      'backlog/001-pem.md': `Found a leaked key: ${pemHeader()}\n`,
      'backlog/002-ghtoken.md': `Rotate this: ${ghTokenDigits()}\n`,
      'backlog/003-labeled-quoted.md': 'password: "hunter2Trombone"\n',
      // Mismatched quote — must NOT flag (the manual \1 replication, the whole point of this fixture).
      'backlog/004-labeled-mismatched-quote.md': "password: \"hunter2Trombone'\n",
      'backlog/005-blob.md': 'Payload: Qx7mK2pL9vN4wR8tY3sJ6hG1fD5bC0eA9zX2qW7mN4v\n',
      'backlog/006-personal-email.md': 'Contact jordan.smith@example.com for follow-up.\n',
      'backlog/007-service-email-passes.md': 'origin is git@github.com:web-everything/web-everything.git\n',
      'backlog/008-public-ip.md': 'server at 8.8.8.8 handles DNS.\n',
      'backlog/009-private-ip-passes.md': 'bridge at 127.0.0.1:8080 and 192.168.1.1.\n',
      'backlog/010-ipv6.md': 'Address: 2001:0db8:85a3:0000:8a2e\n',
      'backlog/011-git-sha-passes.md': 'commit 2acf9e283e0eb72837964d9c58d049789a19dde3 landed\n',
      'backlog/012-hyphen-prose-passes.md': 'the UTF-16-code-unit boundary and JS-first-vs-CSS-first debate\n',
      'agent-memory-src/mem-001.md': `AWS key ${awsDigits()} leaked in logs.\n`,
      'backlog/013-npm.md': `registry ${['npm', '_', 'a'.repeat(36)].join('')}\n`,
      'backlog/014-upper-scheme.md': `${['HTTPS://admin', ['hunter2', 'Trombone', '@db.internal'].join('')].join(':')}\n`,
      'backlog/015-named-key.md': `key ${['s', 'k-ant-', 'a-'.repeat(8)].join('')}\n`,
    };
    for (const [rel, content] of Object.entries(files)) writeFileSync(join(dir, rel), content);

    try {
      const js = normalize(scanPublishSecrets(readDocs(dir, ['backlog', 'agent-memory-src'])));
      const rust = normalize(runRust(dir));
      expect(js.length).toBeGreaterThan(0); // guard against a vacuous fixture
      expect(js.some((f) => f.startsWith('backlog/006'))).toBe(true);
      expect(rust.some((f) => f.startsWith('backlog/006'))).toBe(true);
      expect(rust).toEqual(js);
      // Pin the specific negative: the mismatched-quote file must carry no finding at all, in EITHER output.
      expect(js.some((f) => f.startsWith('backlog/004'))).toBe(false);
      expect(rust.some((f) => f.startsWith('backlog/004'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the parallel scan (multiple --max-workers) still matches the JS reference', () => {
    const js = normalize(scanPublishSecrets(readDocs(ROOT, ['backlog', 'agent-memory-src'])));
    for (const n of [1, 2, 4]) {
      const rust = normalize(runRust(ROOT, [`--max-workers=${n}`]));
      expect(rust).toEqual(js);
    }
  });

  it('the DEFAULT worker count (no flag/env) and the WE_SCAN_MAX_WORKERS env override both match', () => {
    // Locks in the fixed stopgap default (3, until the operation manager can set this per-run) AND the env
    // var the future manager will use to set it without a flag at every call site.
    const js = normalize(scanPublishSecrets(readDocs(ROOT, ['backlog', 'agent-memory-src'])));
    expect(normalize(runRust(ROOT))).toEqual(js);
    expect(normalize(runRust(ROOT, [], { WE_SCAN_MAX_WORKERS: '2' }))).toEqual(js);
  });
});


import { afterAll as privateAfterAll } from 'vitest';
import { realpathSync as privateRealpath } from 'node:fs';
import privateCargo from '../rust-scan/Cargo.toml?raw';
import privateLock from '../rust-scan/Cargo.lock?raw';
import privateMain from '../rust-scan/src/main.rs?raw';
import privateMatcher from '../rust-scan/src/private_match.rs?raw';
import privateBacklog from '../rust-scan/src/backlog_meta.rs?raw';
import privateCitation from '../rust-scan/src/citation_check.rs?raw';
import privateLocus from '../rust-scan/src/locus_prefix.rs?raw';
import privateSecret from '../rust-scan/src/secret_scrub.rs?raw';
import privateStdout from '../rust-scan/src/stdout_flush.rs?raw';

// Private policy transport is independent of the existing repository scanner tests.
describe('we-scan private-match parity', () => {
  const email = ['synthetic-mailbox', 'example.invalid'].join('@');
  const service = 'kiln.example.invalid';
  const policy = { version: 1, patterns: [{ category: 'email', value: email }, { category: 'service', value: service }] };
  const bytes = (p = policy) => Buffer.from(typeof p === 'string' ? p : JSON.stringify(p));
  let api, privateRoot, privateBin;
  beforeAll(async () => {
    api = await import('../lib/private-publish-policy.mjs');
    if (!hasCargo) return; // P0 fails explicitly; no new test is skipped.
    privateRoot = privateRealpath(mkdtempSync(join(tmpdir(), 'private-parity-')));
    mkdirSync(join(privateRoot, 'src'));
    for (const [path, source] of Object.entries({ 'Cargo.toml': privateCargo, 'Cargo.lock': privateLock,
      'src/main.rs': privateMain, 'src/private_match.rs': privateMatcher, 'src/backlog_meta.rs': privateBacklog,
      'src/citation_check.rs': privateCitation, 'src/locus_prefix.rs': privateLocus,
      'src/secret_scrub.rs': privateSecret, 'src/stdout_flush.rs': privateStdout })) writeFileSync(join(privateRoot, path), source);
    privateBin = join(privateRoot, 'target', 'release', 'we-scan');
    execFileSync('cargo', ['build', '--release', '--offline', '--locked'], { cwd: privateRoot, stdio: 'pipe', timeout: 180000, maxBuffer: 1048576 });
  }, 180000);
function row(category, value) { return { category, value }; }
function changedRow(value, category = 'service') { return { ...policy, patterns: [policy.patterns[0], row(category, value)] }; }
function byteCases() {
  const raw = JSON.stringify(policy);
  const invalid = [
    raw.replace('kiln.example.invalid', '\\u00e9.invalid'),
    '{', '\ufeff' + raw, Buffer.from([255]), raw.replace('"version":1', '"version":1,"version":1'),
    raw.replace('"category":"email"', '"category":"email","category":"email"'),
    raw.replace('"version":1', '"extra":0,"version":1'), raw.replace('"category":"email"', '"extra":0,"category":"email"'),
    { ...policy, version: 2 }, { ...policy, version: '1' }, { ...policy, patterns: {} },
    { ...policy, patterns: [] }, { ...policy, patterns: [policy.patterns[0]] }, { ...policy, patterns: [policy.patterns[1]] },
    { ...policy, patterns: [null, policy.patterns[1]] }, changedRow(service, 'other'),
    ...['A.invalid', 'a .invalid', 'a\n.invalid', 'é.invalid', '\ud800.invalid', 'aa', 'a'.repeat(255),
      'a'.repeat(64) + '.invalid', '-a.invalid', 'a-.invalid', 'single'].map(v => changedRow(v)),
    ...[['a', 'b', 'c'].join('@'), ['','b'].join('@'), ['a',''].join('@')].map(v => changedRow(v, 'email')),
    { ...policy, patterns: [...policy.patterns, policy.patterns[0]] },
    [1, policy.patterns.map(p => [p.category, p.value])],
    [1, policy.patterns],
    { ...policy, patterns: [['email', email], policy.patterns[1]] },
    { ...policy, patterns: [policy.patterns[0], ['service', service]] },
    [1, Array.from({ length: 129 }, (_, i) => i ? row('service', `s${i}.invalid`) : policy.patterns[0])],
  ];
  const cases = invalid.map((p, i) => ({ name: `invalid-${i}`, policyBytes: Buffer.isBuffer(p) ? p : bytes(p), textBytes: Buffer.from('clean'), reason: 'invalid' }));
  for (const version of ['1.0', '1e0']) cases.push({ name: version, policyBytes: bytes(raw.replace('"version":1', `"version":${version}`)), textBytes: Buffer.from('clean') });
  for (const value of ['a'.repeat(63) + '.invalid', 'a'.repeat(63) + '.' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' + 'd'.repeat(62)])
    cases.push({ name: 'valid-value-boundary', policyBytes: bytes(changedRow(value)), textBytes: Buffer.from('clean') });
  for (const [count, total] of [[128, null], [129, null], [128, 16384], [128, 16385]]) {
    const patterns = [policy.patterns[0]];
    for (let i = 1; i < count; i++) patterns.push(row('service', `s${i}.invalid`));
    if (total) {
      let remaining = total - patterns.reduce((n, p) => n + p.value.length, 0);
      for (let i = 1; remaining && i < count; i++) {
        const extra = Math.min(remaining, 240 - patterns[i].value.length); remaining -= extra;
        patterns[i].value = ('a'.repeat(50) + '.').repeat(Math.floor(extra / 51)) + 'b'.repeat(extra % 51) + patterns[i].value;
      }
      expect(remaining).toBe(0);
    }
    cases.push({ name: `limit-${count}-${total}`, policyBytes: bytes({ version: 1, patterns }), textBytes: Buffer.from('clean'), reason: count > 128 || total > 16384 ? 'limit' : undefined });
  }
  cases.push({ name: 'limit-129-positional', policyBytes: bytes({ version: 1, patterns: Array.from({ length: 129 }, (_, i) => i ? ['service', `s${i}.invalid`] : ['email', email]) }), textBytes: Buffer.from('clean'), reason: 'limit' });
  return cases;
}

  privateAfterAll(() => { if (privateRoot) rmSync(privateRoot, { recursive: true, force: true }); });
  const run = input => spawnSync(privateBin ?? 'missing-private-match-binary', ['private-match'], { input, cwd: privateRoot ?? tmpdir(), env: {}, encoding: 'utf8', timeout: 10000, maxBuffer: 1048576 });
  it('private_parity_cargo_required', () => expect(hasCargo).toBe(true));
  it('private_policy_cross_language_table', () => {
    const rows = byteCases();
    for (const text of [email.toUpperCase(), `x${email}y`, `https://${service}/x`, `${service} ${email}`, 'clean', service.replace('k', 'K'), service.replace('i', 'İ'), 'ｋｉｌｎ.example.invalid', 'x'.repeat(1048576), 'x'.repeat(1048577)])
      rows.push({ policyBytes: bytes(), textBytes: Buffer.from(text) });
    rows.push({ policyBytes: bytes(), textBytes: Buffer.from([255]) });
    const classes = new Set(); let encoderChecked = false;
    for (const { policyBytes, textBytes } of rows) {
      let status, reasons, stderr = '';
      try {
        const p = api.parsePrivatePolicy(policyBytes);
        let text; try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(textBytes); }
        catch { throw new api.PrivatePolicyError('private-input-refused', 'input-invalid'); }
        reasons = api.privateReasons(text, p); status = reasons.length ? 1 : 0;
      } catch (e) { status = 2; stderr = `${e.code} ${e.reason}\n`; }
      const frame = Buffer.concat([Buffer.from(`${policyBytes.length}\n`), policyBytes, textBytes]);
      if (!encoderChecked && policyBytes.equals(bytes()) && status !== 2) {
        expect(frame).toEqual(api.encodePrivatePolicyFrame(api.parsePrivatePolicy(policyBytes), textBytes.toString())); encoderChecked = true;
      }
      const result = run(frame); classes.add(status);
      expect(result.stderr).toBe(stderr); expect(result.status).toBe(status);
      if (status === 2) expect(result.stdout).toBe(''); else expect(JSON.parse(result.stdout)).toEqual(reasons);
    }
    expect([...classes].sort()).toEqual([0, 1, 2]); expect(encoderChecked).toBe(true);
  });
  it('private_frame_refuses', () => {
    for (const [input, error] of [['', 'private-input-refused frame'], ...['0','065536','abc','123456'].map(h => [h+'\n', 'private-input-refused frame']),
      ['65537\n', 'private-policy-unavailable limit'], ['10\n{}', 'private-policy-unavailable invalid'],
      [Buffer.concat([Buffer.from(`${bytes().length}\n`), bytes(), Buffer.from([255])]), 'private-input-refused input-invalid']]) {
      const result = run(input); expect(result.status).toBe(2); expect(result.stdout).toBe(''); expect(result.stderr).toBe(error+'\n');
    }
  });
});
