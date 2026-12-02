import { beforeEach, afterEach, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { policyReadKind, PROCESS_METHODS } from './policy-isolation.mjs';

const state = vi.hoisted(() => ({ root: null, file: null, unexpected: [] }));
const sourceRoot = resolve(fileURLToPath(import.meta.url), '../../../..');

vi.mock('node:fs', async original => {
  const fs = await original();
  const guarded = { ...fs, readFileSync(path, ...args) {
    if (!state.root) return fs.readFileSync(path, ...args);
    const name = path instanceof NodeURL ? fileURLToPath(path) : String(path);
    if (name.startsWith(state.root + '/')) return fs.readFileSync(path, ...args);
    const kind = policyReadKind(path, sourceRoot);
    if (kind === 'source') return fs.readFileSync(path, ...args);
    if (kind === 'configuration') return fs.readFileSync(state.file, ...args);
    state.unexpected.push(name);
    throw Error('undeclared fixture read: ' + name);
  } };
  // Vite's web transform may read static named imports through the default export.
  return { ...guarded, default: guarded };
});

vi.mock('node:child_process', async original => {
  const cp = await original();
  const guarded = { ...cp, ...Object.fromEntries(PROCESS_METHODS.map(method => [method, (...args) => {
    if (!state.root) return cp[method](...args);
    state.unexpected.push(`child_process.${method}: ${String(args[0])}`);
    throw Error('fixture forbids external processes');
  }])) };
  return { ...guarded, default: guarded };
});

/** Register only inside the describe whose runtime reads need isolation. Import before runtime modules. */
export function usePolicyFixture(now) {
  beforeEach(() => {
    state.root = mkdtempSync(join(tmpdir(), 'escalated-policy-'));
    state.cwd = vi.spyOn(process, 'cwd').mockReturnValue(state.root);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    state.file = join(state.root, 'policy.json');
    state.unexpected = [];
    writeFileSync(state.file, '{}');
  });
  afterEach(() => {
    const { root, unexpected } = state;
    state.root = null;
    state.cwd.mockRestore();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
    expect(unexpected).toEqual([]);
  });
  return state;
}
