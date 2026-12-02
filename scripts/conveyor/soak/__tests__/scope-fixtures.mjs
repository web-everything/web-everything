import { afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { URL } from 'node:url';
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
export const fixture = () => { const root = mkdtempSync(join(tmpdir(), 'inert-soak-')); roots.push(root); return root; };
export function write(root, path, source = 'fixture') {
  mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), source);
}
export function raw(path, overrides = {}) {
  const status = overrides.status ?? 'M';
  const record = { oldmode: status === 'A' ? '000000' : '100644', newmode: status === 'D' ? '000000' : '100644',
    oldsha: status === 'A' ? '0'.repeat(40) : 'a'.repeat(40), newsha: status === 'D' ? '0'.repeat(40) : 'b'.repeat(40), ...overrides };
  return `:${record.oldmode} ${record.newmode} ${record.oldsha} ${record.newsha} ${status}\0${path}\0`;
}
export const isolatedEnv = root => ({ PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: root, TMPDIR: root,
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' });
export const selectorSource = readFileSync(new URL('../soak-scope.mjs', import.meta.url), 'utf8');
export function cli(root, input, config) {
  write(root, 'scripts/conveyor/soak/soak-scope.mjs', selectorSource);
  write(root, 'scripts/conveyor/soak/inert-docs.json', config === undefined
    ? readFileSync(new URL('../inert-docs.json', import.meta.url), 'utf8') : JSON.stringify(config));
  return spawnSync(process.execPath, ['scripts/conveyor/soak/soak-scope.mjs'], {
    cwd: root, env: isolatedEnv(root), input, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
  });
}
