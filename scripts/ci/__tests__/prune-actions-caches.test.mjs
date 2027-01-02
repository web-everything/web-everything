// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import { overlayLanguage, parseCaches, parseOpenPrs, selectCachesToDelete } from '../prune-actions-caches.mjs';

const script = fileURLToPath(new URL('../prune-actions-caches.mjs', import.meta.url));
const c = (id, key, created_at, ref = 'refs/heads/main') => ({ id, key, ref, created_at });
// Key layout sampled in review; its abbreviated commit is reconstructed for fixtures.
const overlayKey = (language, id) => `codeql-overlay-base-database-1-c801913f1ee29663-${language}-2.27.5-a8ce0d12ae780000000000000000000000000000-${45461855920 + id}-1`;
// Verbatim actions/caches key supplied by the live inventory in PR #7803's review.
const sampledTrapKey = 'codeql-trap-1-2.27.6-javascript-67910583091ef155da1caab9e92943ef01a97934';
// Derive language and identity variants from the sampled format for retention cases.
const trapKey = (language, id) => sampledTrapKey.replace('javascript', language)
  .replace('67910583091ef155da1caab9e92943ef01a97934', id.toString(16).padStart(40, '0'));
const trap = (id, day, language = 'javascript', ref) => c(id, trapKey(language, id), `2026-11-${day}T00:00:00Z`, ref);
const js = (id, day, ref) => c(id, overlayKey('javascript', id), `2026-11-${day}T00:00:00Z`, ref);
const py = (id, day, ref) => c(id, overlayKey('python', id), `2026-11-${day}T00:00:00Z`, ref);
const ids = (r) => r.map((d) => d.id).sort((a, b) => a - b);

describe('prune-actions-caches', () => {
  it('parses the language after the components hash in the review-sampled CodeQL key layout', () => {
    expect(overlayLanguage(overlayKey('javascript', 1))).toBe('javascript');
    expect(overlayLanguage(overlayKey('python', 2))).toBe('python');
    expect(overlayLanguage(overlayKey('csharp', 3).replace('2.27.5', '2.28.0'))).toBe('csharp');
    expect(overlayLanguage(overlayKey('c-cpp', 4).replace('2.27.5', '2.28.0-rc.1'))).toBe('c-cpp');
    expect(overlayLanguage(overlayKey('javascript', 5).toUpperCase())).toBe('javascript');
    expect(overlayLanguage('codeql-overlay-base-database-1-abc1-javascript')).toBeNull();
    expect(overlayLanguage('node-cache-Linux-x64-npm-aaa')).toBeNull();
    expect(overlayLanguage(`${overlayKey('javascript', 1)}\n`)).toBeNull();
    expect(overlayLanguage(overlayKey('javascript', 1).replace('c801913f1ee29663', 'not-a-components-hash'))).toBeNull();
  });

  it('keeps the newest overlay per language and lists the rest for deletion', () => {
    const caches = [js(1, '20'), js(2, '22'), js(3, '21'), py(4, '19'), py(5, '23')];
    expect(ids(selectCachesToDelete(caches, new Set()))).toEqual([1, 3, 4]);
  });

  it('keeps only the newest TRAP cache per ref and language', () => {
    const caches = [
      trap(1, '20'), { ...trap(2, '22'), key: trapKey('javascript', 2).replace('trap-1-', 'trap-2-') }, trap(3, '21'),
      trap(4, '19', 'python'), trap(5, '23', 'python'),
      trap(6, '24', 'javascript', 'refs/pull/9/merge'),
      trap(7, '21', 'javascript', 'refs/pull/9/merge'),
      trap(8, '25', 'javascript', 'refs/pull/5/merge'),
      trap(9, '26', 'c-cpp'), trap(10, '20', 'c-cpp'),
      { ...trap(11, '18'), key: trapKey('javascript', 11).toUpperCase() },
      trap(12, '26', 'cpp'), trap(13, '20', 'cpp'),
    ];
    expect(ids(selectCachesToDelete(caches, new Set([9])))).toEqual([1, 3, 4, 7, 8, 10, 11, 13]);
  });

  it('prunes the verbatim live TRAP key across CodeQL versions', () => {
    const caches = [
      c(1, sampledTrapKey, '2026-11-20T00:00:00Z'),
      { ...trap(2, '22'), key: trapKey('javascript', 2).replace('2.27.6', '2.28.0') },
    ];
    expect(ids(selectCachesToDelete(caches, new Set()))).toEqual([1]);
  });

  it.each([
    ['overlay', js],
    ['TRAP', (id, day, ref) => trap(id, day, 'javascript', ref)],
  ])('selects each closed-PR %s cache exactly once', (_kind, make) => {
    const ref = 'refs/pull/5/merge';
    const caches = [make(1, '20', ref), make(2, '22', ref)];
    const selectedIds = ids(selectCachesToDelete(caches, new Set()));
    expect(selectedIds).toEqual([1, 2]);
    expect(new Set(selectedIds).size).toBe(selectedIds.length);
  });

  it.each(['refs/heads/main', 'refs/pull/9/merge'])('retains two unknown-language TRAP caches on %s', (ref) => {
    const caches = [trap(1, '20', 'unknown', ref), trap(2, '22', 'unknown', ref)];
    expect(selectCachesToDelete(caches, new Set([9]))).toEqual([]);
  });

  it('retains overlays and TRAP caches independently on the same ref and language', () => {
    const caches = [js(1, '20'), js(2, '22'), trap(3, '21'), trap(4, '23')];
    expect(ids(selectCachesToDelete(caches, new Set()))).toEqual([1, 3]);
  });

  it('keeps an unmatched key outside closed PRs', () => {
    const keys = ['other-key', 'codeql-trap-', 'codeql-trap-1-2.27.6-javascript-',
      'codeql-trap-1-javascript-content', `${trapKey('javascript', 1)}\n`,
      `${trapKey('javascript', 1)}\r`, `${trapKey('javascript', 1)}\u2028`];
    const caches = keys.flatMap((key, i) => ['refs/heads/main', 'refs/pull/9/merge'].flatMap((ref, j) => [
      c(i * 4 + j * 2 + 20, key, '2026-11-01T00:00:00Z', ref),
      c(i * 4 + j * 2 + 21, key, '2026-11-02T00:00:00Z', ref),
    ]));
    expect(selectCachesToDelete([...caches, trap(1, '20'), trap(2, '22')], new Set([9])).map(d => d.id)).toEqual([1]);
  });

  it('deletes an unmatched non-npm key on a closed PR', () => {
    const caches = [
      c(1, 'other-key', '2026-11-01T00:00:00Z', 'refs/pull/5/merge'),
      c(2, 'codeql-trap-unmatched', '2026-11-02T00:00:00Z', 'refs/pull/5/merge'),
      c(3, 'node-cache-x', '2026-11-03T00:00:00Z', 'refs/pull/5/merge'),
    ];
    expect(ids(selectCachesToDelete(caches, new Set()))).toEqual([1, 2]);
  });

  it('groups the same language across components hashes, CodeQL versions, commits and attempts', () => {
    const old = js(1, '20');
    const newest = { ...js(2, '22'), key: overlayKey('javascript', 2)
      .replace('c801913f1ee29663', '0000000000000000')
      .replace('2.27.5', '2.28.0')
      .replace('a8ce0d12ae780000000000000000000000000000', 'ffffffffffffffffffffffffffffffffffffffff')
      .replace(/-1$/, '-2') };
    expect(ids(selectCachesToDelete([old, newest], new Set()))).toEqual([1]);
  });

  it('retention is per ref: a newer PR overlay never evicts the main overlay', () => {
    const caches = [js(1, '20'), js(2, '22', 'refs/pull/9/merge')];
    expect(selectCachesToDelete(caches, new Set([9]))).toEqual([]);
  });

  it('closed-PR overlays are deleted even when newest; open-PR older overlays follow the newest-per-ref rule', () => {
    const caches = [js(1, '20', 'refs/pull/5/merge'), js(2, '21', 'refs/pull/9/merge'), js(3, '22', 'refs/pull/9/merge')];
    expect(ids(selectCachesToDelete(caches, new Set([9])))).toEqual([1, 2]);
  });

  it('never selects node-cache or other non-overlay keys on main', () => {
    const caches = [
      c(10, 'node-cache-Linux-x64-npm-aaa', '2026-11-01T00:00:00Z'),
      c(11, 'node-cache-Linux-x64-npm-aaa', '2026-11-02T00:00:00Z', 'refs/pull/5/merge'),
      c(12, 'other-key', '2026-11-01T00:00:00Z'),
      js(1, '20'), js(2, '22'),
    ];
    expect(ids(selectCachesToDelete(caches, new Set()))).toEqual([1]);
  });

  describe('caches nothing has read for 7 days', () => {
    const now = Date.parse('2027-01-02T12:00:00Z');
    const read = (id, key, last_accessed_at, ref) => ({ ...c(id, key, '2026-12-01T00:00:00Z', ref), last_accessed_at });
    const npm = 'node-cache-Linux-x64-npm-aaa';

    it('go on every ref, npm ones too, and those read since stay', () => {
      const refs = ['refs/heads/main', 'refs/heads/lane/gone', 'refs/heads/gh-readonly-queue/main/pr-5-abc', 'refs/pull/5/merge', 'refs/pull/9/merge'];
      const caches = refs.flatMap((ref, i) => [read(i * 2 + 1, npm, '2026-12-25T12:20:00Z', ref), read(i * 2 + 2, npm, '2026-12-27T12:20:00Z', ref)]);
      expect(ids(selectCachesToDelete(caches, new Set([9]), now))).toEqual([1, 3, 5, 7, 9]);
    });

    it('exactly 7 days is still kept, and so is an unknown last read', () => {
      const caches = [read(1, npm, '2026-12-26T12:00:00Z'), read(2, npm, '2026-12-26T11:59:59Z'), read(3, npm, undefined), read(4, npm, 'garbage')];
      expect(ids(selectCachesToDelete(caches, new Set(), now))).toEqual([2]);
    });

    it('an unread newest TRAP cache goes once, and the newest overlay that is read stays', () => {
      const caches = [read(1, trapKey('javascript', 1), '2026-12-15T16:25:00Z'), read(2, overlayKey('javascript', 2), '2027-01-02T10:48:00Z')];
      expect(selectCachesToDelete(caches, new Set(), now).map((d) => d.id)).toEqual([1]);
    });

    it('nothing goes without open-PR evidence', () => {
      expect(selectCachesToDelete([read(1, npm, '2026-12-01T00:00:00Z')], null, now)).toEqual([]);
    });
  });

  it('selects non-npm caches of closed PRs and keeps open PR caches', () => {
    const caches = [c(20, 'build-x', '2026-11-01T00:00:00Z', 'refs/pull/7/merge'), c(21, 'build-y', '2026-11-01T00:00:00Z', 'refs/pull/8/merge')];
    expect(ids(selectCachesToDelete(caches, new Set([8])))).toEqual([20]);
  });

  it('fails closed without open-PR evidence', () => {
    const caches = [c(20, 'build-x', '2026-11-01T00:00:00Z', 'refs/pull/7/merge'), js(1, '20'), js(2, '21'), trap(3, '20'), trap(4, '21')];
    expect(selectCachesToDelete(caches)).toEqual([]);
  });

  it.each([
    ['refs/heads/main', overlayKey('javascript', 4)],
    ['refs/heads/main', trapKey('javascript', 4)],
    ['refs/pull/7/merge', trapKey('javascript', 4)],
    ['refs/pull/7/merge', overlayKey('javascript', 4)],
    ['refs/pull/7/merge', 'build-x'],
    ['refs/heads/main', 'node-cache-x'],
  ])('invalid timestamps on %s / %s prevent deletion across all selection paths', (ref, key) => {
    const bad = c(4, key, 'garbage', ref);
    const caches = [bad, js(1, '20'), js(2, '21'), c(3, 'build-x', '2026-11-01T00:00:00Z', 'refs/pull/7/merge')];
    expect(selectCachesToDelete(caches, new Set())).toEqual([]);
  });

  it('filters malformed records while still pruning valid main and closed-PR caches', () => {
    const malformed = [null, { id: 'x' }, { ...js(5, '20'), id: '5' }, { ...js(6, '20'), key: null }, { ...js(7, '20'), ref: undefined }];
    const caches = [...malformed, js(1, '20'), js(2, '21'), c(3, 'build-x', '2026-11-01T00:00:00Z', 'refs/pull/7/merge')];
    expect(ids(selectCachesToDelete(caches, new Set()))).toEqual([1, 3]);
  });

  it('rejects malformed enumeration responses', () => {
    expect(() => parseCaches('[{"total_count":0}]')).toThrow();
    expect(() => parseCaches('{}')).toThrow();
    expect(() => parseCaches('[]')).toThrow();
    expect(() => parseOpenPrs('[[{"number":1},{"id":2}]]')).toThrow();
    expect(() => parseOpenPrs('[]')).toThrow();
    expect(() => parseOpenPrs('[{"number":1}]')).toThrow();
    expect([...parseOpenPrs('[[]]')]).toEqual([]);
    expect([...parseOpenPrs('[[{"number":1}],[{"number":2}]]')]).toEqual([1, 2]);
  });

  describe('CLI with a fake gh', () => {
    const run = (extraArgs, options = {}) => {
      const dir = mkdtempSync(join(tmpdir(), 'prune-caches-'));
      const log = join(dir, 'calls.log');
      const fake = join(dir, 'gh');
      const payload = {
        caches: [{ actions_caches: options.caches ?? [js(1, '20'), js(2, '22'), c(3, 'node-cache-x', '2026-11-01T00:00:00Z')].map(c => ({ ...c, size_in_bytes: 1500000000 })) }],
        pulls: [[{ number: 1 }]],
      };
      writeFileSync(
        fake,
        `#!/usr/bin/env node\nconst fs=require('fs');const a=process.argv.slice(2).join(' ');fs.appendFileSync(${JSON.stringify(log)},a+'\\n');\n` +
          `const p=${JSON.stringify(payload)},o=${JSON.stringify(options)};
if(a.includes('-X DELETE'))process.exit(0);
if(a.includes('/pulls')){
  if(o.pullsExit){process.stderr.write('pulls unavailable');process.exit(o.pullsExit);}
  process.stdout.write(o.pullsRaw ?? JSON.stringify(p.pulls));
}else if(a.endsWith('/actions/cache/usage')){
  process.stdout.write(o.usageRaw ?? JSON.stringify({active_caches_size_in_bytes:o.usageBytes ?? 3000000000}));
}else{
  const deleted=fs.readFileSync(${JSON.stringify(log)},'utf8').split('\\n').filter(l=>l.includes('-X DELETE')).map(l=>Number(l.split('/').pop()));
  const records=p.caches[0].actions_caches.filter(c=>!deleted.includes(c.id) && !(o.loseNpm && deleted.length && c.key.startsWith('node-cache-')));
  process.stdout.write(deleted.length && o.afterRaw !== undefined ? o.afterRaw : JSON.stringify([{actions_caches:deleted.length && o.after !== undefined ? o.after : records}]));
}\n`,
      );
      chmodSync(fake, 0o755);
      const r = spawnSync(process.execPath, [options.script ?? script, '--repo=o/r', ...extraArgs], {
        cwd: dir,
        env: { PATH: process.env.PATH, GH_BIN: fake },
        encoding: 'utf8',
        timeout: 10_000,
      });
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      return { r, calls, deletes: calls.filter((l) => l.includes('-X DELETE')) };
    };

    it('dry-run issues no DELETE calls', () => {
      const { r, deletes } = run([]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('would delete 1 ');
      expect(deletes).toEqual([]);
    });

    it('requires --apply for post-run acceptance without issuing any gh call', () => {
      const r = spawnSync(process.execPath, [script, '--verify-acceptance'], {
        env: { ...process.env, GH_BIN: '/nonexistent/gh' }, encoding: 'utf8', timeout: 10_000,
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('--verify-acceptance requires --apply');
    });

    it('--apply deletes only the older overlay', () => {
      const { r, deletes } = run(['--apply']);
      expect(r.status).toBe(0);
      expect(deletes).toEqual(['api -X DELETE repos/o/r/actions/caches/1']);
    });

    it('prunes TRAP caches through the CLI and verifies listed sizes and npm preservation', () => {
      const caches = [
        c(1, sampledTrapKey, '2026-11-20T00:00:00Z'), trap(2, '22'), trap(3, '23', 'python'),
        trap(4, '24', 'javascript', 'refs/pull/7/merge'),
        c(5, 'node-cache-x', '2026-11-01T00:00:00Z', 'refs/pull/7/merge'),
      ].map(cache => ({ ...cache, size_in_bytes: 1040000000 }));
      const dry = run(['--require-candidates'], { caches });
      expect(dry.r.status).toBe(0);
      expect(dry.r.stdout).toContain('2 of 5 caches selected');
      expect(dry.deletes).toEqual([]);
      const applied = run(['--apply', '--verify-acceptance'], { caches });
      expect(applied.r.status).toBe(0);
      expect(applied.deletes).toEqual([
        'api -X DELETE repos/o/r/actions/caches/1',
        'api -X DELETE repos/o/r/actions/caches/4',
      ]);
      expect(applied.r.stdout).toContain('Acceptance passed: 3120000000 bytes < 4000000000; all 1 kept npm cache IDs remain');
    });

    it('accepts that an npm cache unread for 7 days is gone after the run', () => {
      const caches = [
        { ...c(1, 'node-cache-x', '2026-11-01T00:00:00Z'), last_accessed_at: '2026-11-02T00:00:00Z', size_in_bytes: 2500000000 },
        { ...c(2, 'node-cache-y', '2026-11-01T00:00:00Z'), last_accessed_at: new Date().toISOString(), size_in_bytes: 2500000000 },
      ];
      const { r, deletes } = run(['--apply', '--verify-acceptance'], { caches });
      expect(r.status).toBe(0);
      expect(deletes).toEqual(['api -X DELETE repos/o/r/actions/caches/1']);
      expect(r.stdout).toContain('all 1 kept npm cache IDs remain');
    });

    it('fails the final check when a selection picks an npm cache that was read lately', () => {
      const source = readFileSync(script, 'utf8');
      const wrong = source.replace('if (unread(c, now)) {', "if (c.key.startsWith('node-cache-')) {");
      expect(wrong).not.toBe(source);
      const wrongScript = join(realpathSync(mkdtempSync(join(tmpdir(), 'prune-wrong-'))), 'prune-actions-caches.mjs');
      writeFileSync(wrongScript, wrong);
      const caches = [{ ...c(1, 'node-cache-x', '2026-11-01T00:00:00Z'), last_accessed_at: new Date().toISOString(), size_in_bytes: 1000 }, { ...js(2, '22'), size_in_bytes: 1000 }];
      const { r, deletes } = run(['--apply', '--verify-acceptance'], { caches, script: wrongScript });
      expect(deletes).toEqual(['api -X DELETE repos/o/r/actions/caches/1']);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('pre-run npm cache IDs missing');
    });

    it('rejects a negative remaining size even when it cancels an oversized positive record', () => {
      const { r } = run(['--apply', '--verify-acceptance'], {
        after: [
          { ...c(3, 'node-cache-x', '2026-11-01T00:00:00Z'), size_in_bytes: 5000000000 },
          { id: 9, size_in_bytes: -2000000000 },
        ],
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('every remaining cache size and their sum must be safe non-negative integers');
      expect(r.stdout).not.toContain('Acceptance passed');
    });

    it.each([
      { pullsRaw: 'garbage' },
      { pullsRaw: '[{"number":1}]' },
      { pullsExit: 1 },
    ])('aborts before any DELETE when the second gh call fails: %j', (options) => {
      const { r, deletes } = run(['--apply'], options);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/JSON|array|failed/);
      expect(deletes).toEqual([]);
    });

    it('invalid timestamps abort --apply before deleting valid main or closed-PR caches', () => {
      const { r, deletes } = run(['--apply'], { caches: [js(1, '20'), js(2, '21'), { ...js(4, '20'), created_at: 'garbage' }, js(5, '20', 'refs/pull/7/merge')] });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('timestamp');
      expect(deletes).toEqual([]);
    });

    it('live dry-run gate requires at least one candidate and never deletes', () => {
      const selected = run(['--require-candidates']);
      expect(selected.r.status).toBe(0);
      expect(selected.r.stdout).toContain('would delete 1 ');
      expect(selected.deletes).toEqual([]);
      const empty = run(['--require-candidates'], { caches: [js(2, '22')] });
      expect(empty.r.status).toBe(1);
      expect(empty.r.stderr).toContain('No pruning candidates');
      expect(empty.deletes).toEqual([]);
    });

    it('measures acceptance from the post-delete list', () => {
      const { r, calls, deletes } = run(['--apply', '--verify-acceptance'], { usageBytes: 11020000000 });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('Acceptance passed: 3000000000 bytes < 4000000000; all 1 kept npm cache IDs remain');
      expect(deletes).toEqual(['api -X DELETE repos/o/r/actions/caches/1']);
      expect(calls).toEqual([
        'api --paginate --slurp repos/o/r/actions/caches?per_page=100',
        'api --paginate --slurp repos/o/r/pulls?state=open&per_page=100',
        'api -X DELETE repos/o/r/actions/caches/1',
        'api --paginate --slurp repos/o/r/actions/caches?per_page=100',
      ]);
    });

    const remaining = (size) => [{ ...c(3, 'node-cache-x', '2026-11-01T00:00:00Z'), size_in_bytes: size }];
    it.each([
      { after: remaining(4000000000) },
      { after: remaining(5000000000) },
      { after: remaining(undefined) },
      { after: remaining(null) },
      { after: remaining(-1) },
      { after: remaining(0.5) },
      { after: remaining('3000000000') },
      { after: remaining(Number.MAX_SAFE_INTEGER + 1) },
      { after: [...remaining(Number.MAX_SAFE_INTEGER), { id: 9, size_in_bytes: 1 }] },
      { after: [...remaining(1), null] },
      { afterRaw: '[{}]' },
      { afterRaw: '[]' },
      { afterRaw: 'garbage' },
      { loseNpm: true },
    ])('fails operational acceptance on excessive/unknown listed sizes or missing npm IDs: %j', (options) => {
      // loseNpm applies only after a DELETE so the pre-run inventory includes it.
      const { r } = run(['--apply', '--verify-acceptance'], options);
      expect(r.status).toBe(1);
      expect(r.stdout).not.toContain('Acceptance passed');
      expect(r.stderr).toMatch(/Acceptance failed|actions_caches|JSON|nonempty array/);
    });

    it('accepts a listed total one byte below the limit', () => {
      const { r } = run(['--apply', '--verify-acceptance'], { after: remaining(3999999999) });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('Acceptance passed: 3999999999 bytes');
    });
  });

  it('workflow is scheduled, least-privilege and runs the script', () => {
    const wf = yaml.load(readFileSync(new URL('../../../.github/workflows/cache-hygiene.yml', import.meta.url), 'utf8'));
    expect(wf.on.schedule).toEqual([{ cron: '17 5 * * *' }]);
    expect(wf.permissions).toEqual({ actions: 'write', contents: 'read', 'pull-requests': 'read' });
    expect(JSON.stringify(wf.jobs)).toContain('prune-actions-caches.mjs --apply --verify-acceptance');
  });
});
