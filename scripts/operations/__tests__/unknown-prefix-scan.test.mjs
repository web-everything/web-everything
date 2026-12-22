import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { deliveryLocusForScope } from '../../lib/repo-profile.mjs';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';
import { scanUnknownPrefixes, runUnknownPrefixScan } from '../unknown-prefix-scan.mjs';

const item = (file, frontmatter) => ({ file, text: `---\n${frontmatter}\n---\n# Fixture\n` });

describe('LS-GUARD production-parser scope scan', () => {
  it('inline array scope is scanned', () => {
    const result = scanUnknownPrefixes([item('backlog/1-inline.md', 'status: open\nscope: [we:a, outside:b]')]);
    expect(result.flagged).toEqual([{ file: 'backlog/1-inline.md', id: '1', status: 'open', unknown: ['outside'] }]);
    expect(result.cleared).toBe(false);
  });
  it('multiline array with an unknown second entry is scanned', () => {
    const result = scanUnknownPrefixes([item('backlog/2-multiline.md', 'status: open\nscope:\n  - we:a\n  - outside:b')]);
    expect(result.flagged).toEqual([{ file: 'backlog/2-multiline.md', id: '2', status: 'open', unknown: ['outside'] }]);
    expect(result.cleared).toBe(false);
  });
  it('scalar scope is ignored, as the loader ignores it', () => {
    const result = scanUnknownPrefixes([item('backlog/3-scalar.md', 'scope: outside:b')]);
    expect(result.ignored).toEqual([{ file: 'backlog/3-scalar.md', id: '3', reason: 'non-array-scope' }]);
    expect(result.flagged).toEqual([]);
    expect(result.cleared).toBe(true);
  });
  it('malformed frontmatter blocks clearance', () => {
    const result = scanUnknownPrefixes([item('backlog/4-bad.md', 'graduatedTo: a: b')]);
    expect(result.failures).toEqual([{ file: 'backlog/4-bad.md', id: '4', reason: expect.any(String) }]);
    expect(result.failures[0].reason.length).toBeGreaterThan(0);
    expect(result.parsed).toBe(result.files - 1);
    expect(result.flagged).toEqual([]);
    expect(result.cleared).toBe(false);
  });
  it('registered-only corpus clears, terminal items do not block', () => {
    const result = scanUnknownPrefixes([
      item('backlog/5-we.md', 'status: open\nscope: [we:a]'),
      item('backlog/6-ls.md', 'status: open\nscope: [longshore:x]'),
      item('backlog/7-resolved.md', 'status: resolved\nscope: [outside:b]'),
      item('backlog/8-closed.md', 'status: closed\nscope: [outside:c]'),
    ]);
    expect(result).toMatchObject({ cleared: true, files: 4, parsed: 4, failures: [], flagged: [], ignored: [] });
    expect(result.terminal).toEqual([
      { file: 'backlog/7-resolved.md', id: '7', status: 'resolved', unknown: ['outside'] },
      { file: 'backlog/8-closed.md', id: '8', status: 'closed', unknown: ['outside'] },
    ]);
  });
  it('scan output is identifiable by file and item ID', () => {
    const result = scanUnknownPrefixes([
      item('backlog/xab12cd-other.md', 'scope: [we:a]'),
      item('backlog/1695-perm-sim.md', 'status: open\nscope:\n  - we:a\n  - outside:b'),
      item('backlog/77-bad.md', 'graduatedTo: a: b'),
    ]);
    expect(result.parsedFiles).toEqual(['backlog/1695-perm-sim.md', 'backlog/xab12cd-other.md']);
    expect(result.parsed).toBe(2);
    expect(result.flagged).toEqual([{ file: 'backlog/1695-perm-sim.md', id: '1695', status: 'open', unknown: ['outside'] }]);
    expect(result.failures).toEqual([{ file: 'backlog/77-bad.md', id: '77', reason: expect.any(String) }]);
    expect(result.cleared).toBe(false);
  });
  it('uses loader normalization and retains an ID without a hyphen', () => {
    const result = scanUnknownPrefixes([item('backlog/99.md', 'scope: ["WE:a MY_REPO:b"]')]);
    expect(result.flagged).toEqual([{ file: 'backlog/99.md', id: '99', status: undefined, unknown: ['my_repo'] }]);
  });
  it.each(['directory', 'read'])('CLI refuses unreadable %s input with a named reason', failure => {
    const lines = [];
    const errors = [];
    const code = runUnknownPrefixScan(['fixture/backlog'], {
      list: () => { if (failure === 'directory') throw new Error('fixture directory denied'); return ['1-a.md']; },
      read: () => { throw new Error('fixture file denied'); },
      write: line => lines.push(line), writeErr: line => errors.push(line),
    });
    expect(code).toBe(1);
    expect(errors.join('')).toContain('unknown-prefix-scan: input-unreadable');
    expect(lines).toEqual([]);
  });
  it.each([true, false])('CLI uses the loader file filter and exits from clearance (%s)', cleared => {
    const lines = [];
    const reads = [];
    const code = runUnknownPrefixScan(['fixture/backlog'], {
      list: () => ['1-a.md', 'nested/2.md', 'nested\\3.md', 'notes.txt'],
      read: file => { reads.push(file); return item('unused', `status: open\nscope: [${cleared ? 'we' : 'outside'}:a]`).text; },
      write: line => lines.push(line), writeErr: () => { throw new Error('unexpected stderr'); },
    });
    expect(reads).toEqual(['fixture/backlog/1-a.md']);
    expect(JSON.parse(lines[0])).toMatchObject({ cleared, files: 1, parsed: 1 });
    expect(code).toBe(cleared ? 0 : 1);
  });
});


// The oracle is independent of the scan and always loads only a temporary corpus.
const loaderPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../src/_data/backlog.js');
const taskTmp = tmpdir();
function oracle(dir, names) {
  const input = join(dir, 'oracle-input.json');
  fs.writeFileSync(input, JSON.stringify(names));
  const output = join(dir, 'oracle.json');
  const env = { ...process.env, WE_BACKLOG_DIR: dir, WE_BACKLOG_INDEX: '0' };
  delete env.WE_BACKLOG_INDEX_DIR;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    const m = await import(${JSON.stringify(loaderPath)});
    const rows = (m.loadBacklogScoped || m.default.loadBacklogScoped)(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
    fs.writeFileSync(${JSON.stringify(output)}, JSON.stringify(rows.map(r => ({ key: r.id, status: r.status, scope: r.scope }))));
  `, output, input], { env, cwd: dir, stdio: 'ignore', timeout: 60000, killSignal: 'SIGKILL' });
  expect(child.status).toBe(0);
  const rows = JSON.parse(fs.readFileSync(output, 'utf8'));
  expect(rows.every(r => names.includes(`${r.key}.md`))).toBe(true);
  return rows;
}

describe('UNKNOWN-PREFIX-SCAN-PARITY', () => {
  let root, corpus;
  beforeEach(() => {
    root = fs.mkdtempSync(join(taskTmp, 'ups-test-'));
    corpus = join(root, 'corpus'); fs.mkdirSync(corpus);
    vi.stubEnv('TMPDIR', root);
  });
  afterEach(() => {
    try {
      expect(fs.readdirSync(root).filter(n => /^ups-(core|load)-/.test(n))).toEqual([]);
      expect(fs.existsSync(join(root, `we-backlog-index-${process.getuid?.() ?? 'unknown'}`))).toBe(false);
    } finally { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); }
  });
  const hidden = 'scope: ["src/a*.mjs outside:src/a*.mjs"]';
  function fixture(id, frontmatter = 'scope: [we:a]', status = 'open') {
    const entry = item(`${id}-fixture.md`, `status: ${status}\n${frontmatter}`);
    fs.writeFileSync(join(corpus, entry.file), entry.text);
    return entry;
  }
  function check(entries, options) {
    const result = scanUnknownPrefixes(entries, options);
    const names = entries.map(e => e.file);
    expect(result.parsedFiles.every(f => names.includes(f))).toBe(true);
    expect(result.parsed + result.failures.length).toBe(result.files);
    return result;
  }
  function expected(entries) {
    return oracle(corpus, entries.map(e => e.file)).filter(r => !['resolved', 'closed'].includes(r.status)
      && deliveryLocusForScope(r.scope).unknown?.length).map(r => r.key.split('-')[0]).sort();
  }
  function childModule(body) {
    const path = join(root, 'loader.mjs');
    fs.writeFileSync(path, `import fs from 'node:fs';\n${body}`);
    return path;
  }
  it('UPS1 scan flags exactly the items whose loader scope has an unknown prefix', () => {
    const entries = [fixture('9001', hidden), fixture('9002'), fixture('9003', 'scope: [scripts/a.mjs]')];
    const result = check(entries);
    expect(result.flagged.map(r => r.id).sort()).toEqual(expected(entries));
    expect(result.cleared).toBe(false);
  });
  it("UPS2 entry split by the loader's second pass exposes an unregistered head and is flagged", () => {
    const entry = fixture('9001', hidden);
    expect(check([entry])).toMatchObject({ cleared: false, flagged: [{ file: entry.file, id: '9001', unknown: ['outside'] }] });
  });
  it('UPS3 mixed-case and padded heads are judged as the loader records them', () => {
    const entries = [fixture('1', 'scope: [" OUTSIDE:b "]'), fixture('2', 'scope: ["We:a"]')];
    const result = check(entries);
    expect(result.flagged.map(r => r.id).sort()).toEqual(expected(entries));
    expect(result.flagged[0].unknown).toEqual(['outside']);
  });
  it('UPS4 scope merged from another field is scanned only as the loader records it', () => {
    const entries = [fixture('1', 'scope: [we:a]\nrelatedProject: outside:b')];
    expect(check(entries).flagged.map(r => r.id)).toEqual(expected(entries));
  });
  it('UPS5 file the loader skips is a loader-skipped failure only', () => {
    const entries = [fixture('1'), fixture('2')];
    const result = check(entries, { loadRecords: (dir, names) => oracle(dir, names).filter(r => r.key !== '2-fixture') });
    expect(result).toMatchObject({ cleared: false, parsed: 1, flagged: [], parsedFiles: [entries[0].file],
      failures: [{ file: entries[1].file, id: '2', reason: 'loader-skipped' }] });
  });
  it('UPS6 loader error fails every non-parse file as loader-error', () => {
    const entries = [fixture('1'), fixture('2')];
    const result = check(entries, { loadRecords: () => { throw new Error('fixture failure'); } });
    expect(result).toMatchObject({ cleared: false, parsed: 0, failures: entries.map(e => ({ file: e.file, reason: 'loader-error' })) });
  });
  it('UPS7 registered-only corpus still clears', () => {
    expect(check([fixture('1'), fixture('2', 'scope: [longshore:x]'), fixture('3', 'scope: [scripts/a.mjs]'),
      fixture('4', 'scope: [outside:b]', 'resolved')])).toMatchObject({ cleared: true, flagged: [], terminal: [{ id: '4' }] });
  });
  it('UPS8 non-array loader scope is ignored, not flagged', () => {
    for (const scope of ['scope: outside:b']) {
      expect(check([fixture('1', scope)])).toMatchObject({ cleared: true, ignored: [{ reason: 'non-array-scope' }], flagged: [] });
    }
  });
  it('empty and all-blank array scopes become non-array loader scopes', () => {
    for (const scope of ['scope: []', 'scope: [" "]']) {
      expect(check([fixture('1', scope)])).toMatchObject({ cleared: true, ignored: [{ reason: 'non-array-scope' }], flagged: [] });
    }
  });
  it('UPS9 matter parse failure is a parse failure only, even when the loader returns nothing', () => {
    expect(check([fixture('1', 'broken: a: b')], { loadRecords: () => [] })).toMatchObject({
      cleared: false, parsed: 0, failures: [{ id: '1', reason: 'parse' }] });
  });
  it('UPS10 nonterminal non-open item with a hidden head is flagged; terminal one is not', () => {
    expect(check([fixture('1', hidden, 'active'), fixture('2', hidden, 'resolved')])).toMatchObject({
      cleared: false, flagged: [{ id: '1', unknown: ['outside'] }], terminal: [{ id: '2', unknown: ['outside'] }], ignored: [] });
  });
  it('UPS11 slug head admission routes to we is not flagged', () => {
    const entries = [fixture('1', 'scope: ["acme/tool:a", we:a]')];
    expect(check(entries).flagged.map(r => r.id)).toEqual(expected(entries));
    expect(check(entries).cleared).toBe(true);
  });
  it('UPS12 parsed plus failures equals files on every corpus', () => {
    const entries = [fixture('1', hidden), fixture('2')];
    check(entries);
    const skipped = check(entries, { loadRecords: () => [] });
    const failed = check(entries, { loadRecords: () => { throw Error('unavailable'); } });
    check([fixture('3', 'broken: a: b')]);
    expect(skipped.parsed).toBe(0); expect(failed.failures).toHaveLength(2);
  });
  it('UPS13 loader child timeout fails every non-parse file as loader-error', () => {
    const marker = join(root, 'started.json');
    const exited = join(root, 'exited');
    const childModulePath = childModule(keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 10000,
      prelude: `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ pid: process.pid, dir: process.env.WE_BACKLOG_DIR }));
        process.on('exit', () => fs.writeFileSync(${JSON.stringify(exited)}, 'exited'));`,
      postlude: 'export async function loadBacklogScoped() { return new Promise(() => {}); }',
    }));
    expect(check([fixture('1'), fixture('2')], { childModulePath, timeout: 1000 })).toMatchObject({ parsed: 0,
      failures: [{ reason: 'loader-error' }, { reason: 'loader-error' }] });
    const started = JSON.parse(fs.readFileSync(marker, 'utf8'));
    expect(fs.existsSync(exited)).toBe(false);
    expect(() => process.kill(started.pid, 0)).toThrow();
    expect(fs.existsSync(started.dir)).toBe(false);
  });
  it.each([
    ['UPS14 loader child nonzero exit is loader-error', 'process.exit(1);'],
    ['UPS15 loader child malformed JSON is loader-error', "fs.writeFileSync(process.argv[1], 'not json'); process.exit(0);"],
    ['UPS16 loader child JSON without a records array is loader-error', "fs.writeFileSync(process.argv[1], JSON.stringify({ rows: [] })); process.exit(0);"],
    ['loader child missing output is loader-error', 'process.exit(0);'],
    ['loader child record without a key is loader-error', "fs.writeFileSync(process.argv[1], JSON.stringify({ records: [{}] })); process.exit(0);"],
  ])('%s', (_title, body) => {
    expect(check([fixture('1')], { childModulePath: childModule(body) })).toMatchObject({ cleared: false, parsed: 0, failures: [{ reason: 'loader-error' }] });
  });
  it('UPS17 mixed corpus keeps parse precedence over loader-error', () => {
    expect(check([fixture('1', 'broken: a: b'), fixture('2')], { childModulePath: childModule('process.exit(1);') }))
      .toMatchObject({ parsed: 0, failures: [{ id: '1', reason: 'parse' }, { id: '2', reason: 'loader-error' }] });
  });
  it('UPS18 index cache stays off under an explicit index dir override', () => {
    const index = join(root, 'index'); fs.mkdirSync(index); vi.stubEnv('WE_BACKLOG_INDEX_DIR', index);
    for (const id of ['1', '2']) {
      const entry = fixture(id);
      const result = check([entry]);
      expect(result.parsedFiles).toEqual([entry.file]);
      expect(result.cleared).toBe(true);
      fs.unlinkSync(join(corpus, entry.file));
    }
    expect(fs.readdirSync(index)).toEqual([]);
  });
  it('UPS19 loader child env sets the corpus dir and index off and drops an inherited index dir', () => {
    const envFile = join(root, 'env.json');
    const canary = 'ups19-canary-value'; vi.stubEnv('UPS19_CANARY', canary);
    const index = join(root, 'index'); vi.stubEnv('WE_BACKLOG_INDEX_DIR', index);
    // Record only the asserted names, because the inherited environment can hold secrets.
    const childModulePath = childModule(`const { WE_BACKLOG_DIR, WE_BACKLOG_INDEX, WE_BACKLOG_INDEX_DIR } = process.env; fs.writeFileSync(${JSON.stringify(envFile)}, JSON.stringify({ WE_BACKLOG_DIR, WE_BACKLOG_INDEX, WE_BACKLOG_INDEX_DIR })); export function loadBacklogScoped() { return [{ id: '1-fixture', scope: ['we:a'] }]; }`);
    fixture('1');
    const lines = [];
    expect(runUnknownPrefixScan([corpus], { childModulePath, write: s => lines.push(s) })).toBe(0);
    expect(JSON.parse(lines[0]).parsedFiles).toEqual([join(corpus, '1-fixture.md')]);
    const raw = fs.readFileSync(envFile, 'utf8');
    expect(raw.includes(canary)).toBe(false);
    const env = JSON.parse(raw);
    expect(Object.keys(env).sort()).toEqual(['WE_BACKLOG_DIR', 'WE_BACKLOG_INDEX']);
    expect(env.WE_BACKLOG_DIR).toBe(corpus); expect(env.WE_BACKLOG_INDEX).toBe('0');
    expect(env.WE_BACKLOG_INDEX_DIR).toBeUndefined();
  });
  it('UPS20 large corpus loads without loader-error', () => {
    const entries = Array.from({ length: 600 }, (_, i) => {
      const entry = fixture(String(i + 1)); entry.text += 'x'.repeat(16384); return entry;
    });
    const result = check(entries);
    expect(result.parsedFiles).toEqual(entries.map(e => e.file).sort());
    expect(result.failures).toEqual([]);
  });
  it.each(['virtual', 'CLI'])('18,000 long filenames clear through the real loader (%s)', mode => {
    const entries = Array.from({ length: 18000 }, (_, i) =>
      item(`${i + 1}-${'a'.repeat(64)}.md`, 'status: open\nscope: [we:a]'));
    expect(Buffer.byteLength(JSON.stringify(entries.map(e => e.file)))).toBeGreaterThan(1350000);
    let result;
    if (mode === 'virtual') {
      result = scanUnknownPrefixes(entries);
    } else {
      for (const entry of entries) fs.writeFileSync(join(corpus, entry.file), entry.text);
      const lines = [];
      const code = runUnknownPrefixScan([corpus], { write: line => lines.push(line) });
      result = JSON.parse(lines[0]);
      expect(code).toBe(0);
    }
    expect(result.failures.length).toBe(0);
    expect(result.parsed).toBe(entries.length);
    expect(result.cleared).toBe(true);
  });
  it('filename transport preserves quotes, controls, shell syntax and Unicode as data', () => {
    const names = ['1-\'".md', '2-`$(echo inert)`.md', '3-\n\r\u2028.md', '4-\u200b\u00e9.md', '--5.md'];
    const seen = join(root, 'names.json');
    const childModulePath = childModule(`export function loadBacklogScoped(names) {
      fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify(names));
      return names.map(name => ({ id: name.slice(0, -3), status: 'open', scope: ['we:a'] }));
    }`);
    const result = check(names.map(name => item(name, 'scope: [we:a]')), { childModulePath });
    expect(result.cleared).toBe(true);
    expect(JSON.parse(fs.readFileSync(seen, 'utf8'))).toEqual(names);
  });
  it.each([
    ['missing', 'fs.unlinkSync(process.argv[2]);'],
    ['malformed', "fs.writeFileSync(process.argv[2], 'not json');"],
  ])('%s filename transport input fails closed and is cleaned up', (_name, corrupt) => {
    const childModulePath = childModule(`${corrupt}
      export function loadBacklogScoped() { return [{ id: '1-fixture', scope: ['we:a'] }]; }`);
    expect(check([fixture('1'), fixture('2', 'broken: a: b')], { childModulePath })).toMatchObject({
      cleared: false, parsed: 0, failures: [{ id: '1', reason: 'loader-error' }, { id: '2', reason: 'parse' }],
    });
  });
  it('empty filename transport clears without loading other corpus files', () => {
    fixture('1', hidden);
    expect(check([], { corpusDir: corpus })).toMatchObject({ cleared: true, files: 0, parsed: 0, failures: [] });
  });
  it('duplicate virtual basenames fail every non-parse file closed', () => {
    const entry = fixture('1');
    expect(check([entry, { ...entry, file: `nested/${entry.file}` }])).toMatchObject({ parsed: 0,
      failures: [{ reason: 'loader-error' }, { reason: 'loader-error' }] });
  });
}, 120000);
