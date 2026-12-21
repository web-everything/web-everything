// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleUrl = new URL('../card-batch-file.mjs', import.meta.url);
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'card-batch-entry-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const run = args => spawnSync(process.execPath, args, {
  cwd: root, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
});

describe('card-batch-file entry detection', () => {
  it.each(['in-process-merge-ai-prs', 'live', 'missing-absolute', 'dangling', 'unrelated', 'absent'])
    ('imports without running the CLI when argv[1] is %s', kind => {
      let entry = kind;
      if (kind === 'missing-absolute') entry = join(root, 'missing.mjs');
      if (kind === 'dangling') symlinkSync(join(root, 'missing.mjs'), join(root, entry));
      if (kind === 'unrelated') writeFileSync(join(root, entry), 'export {};\n');
      const argv = kind === 'absent' ? [] : [entry];
      // Fresh Node imports exercise the real module graph with the same argv shape as node -e callers.
      const result = run(['--input-type=module', '-e',
        `await import(${JSON.stringify(moduleUrl.href)}); process.stdout.write('imported\\n');`, ...argv]);
      expect(result.error).toBeUndefined();
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toBe('imported\n');
      expect(result.stderr).toBe('');
    });

  it.each(['direct', 'symlink'])('still runs the %s CLI and reports missing arguments', kind => {
    const entry = kind === 'direct' ? fileURLToPath(moduleUrl) : join(root, 'entry.mjs');
    if (kind === 'symlink') symlinkSync(moduleUrl, entry);
    const result = run([entry]);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('usage: card-batch-file.mjs --lane=<lane dir> --card=backlog/<id>-<slug>.md');
  });
});
