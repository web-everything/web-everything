// @vitest-environment node
// @repo-scanning-test scope=files
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { scopedScanFiles, scanRoot, selectScanTests } from '../../repo-scan-tests.mjs';

const modules = ['canonical.mjs', 'profile.mjs', 'records.mjs'];
const prefixes = ['scripts/lib/flow-host/', 'scripts/lib/__tests__/flow-host/'];
const testPath = `${prefixes[1]}no-callers.test.mjs`;
const manifestPath = 'scripts/lib/repo-scan-tests.mjs';
const manifestEntry = "{test: 'scripts/lib/__tests__/flow-host/no-callers.test.mjs', scope: 'files', why: 'keeps the unwired flow-host library free of callers anywhere in the repository', matches: (f) => /\\.(mjs|js|cjs|ts|mts|cts|jsx|tsx)$/.test(f), inputs: ['scripts/lib/__tests__/flow-host/no-callers.test.mjs', 'scripts/lib/repo-scan-tests.mjs']}";
const root = fileURLToPath(new URL('../../../../', import.meta.url));

// Repository source is an explicit input. Synthetic trees use the same walker with an injected root and fs.
function walk(repo, io, dir = '') {
  return io.readdirSync(join(repo, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '.git' || entry.name === 'node_modules') return [];
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return walk(repo, io, path);
    return entry.isFile() && /\.(mjs|js|cjs|ts|mts|cts|jsx|tsx)$/.test(path) ? [path] : [];
  });
}
function scan(files) {
  return files.filter(({ path, text }) => {
    if (prefixes.some((prefix) => path.startsWith(prefix))) return false;
    // Remove only the exact registered entry. Identical literals outside it still count as callers.
    if (path === manifestPath) text = text.replace(manifestEntry, '');
    return text.includes('flow-host');
  }).map(({ path }) => path);
}
function importSpecifiers(source) {
  // A quoted schema field named "from" is data, not an import keyword.
  return [...source.matchAll(/(?:(?<!['"])\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

it('module-set-present-and-unimported', () => {
  for (const name of modules) expect(existsSync(join(root, prefixes[0], name)), name).toBe(true);
  const repo = scanRoot(root);
  const files = scopedScanFiles(walk(repo, { readdirSync })).map((path) => ({ path, text: readFileSync(join(repo, path), 'utf8') }));
  expect(scan(files)).toEqual([]);
});

describe('scanner-self-test', () => {
  it('distinguishes quoted schema fields from every supported import form', () => {
    expect(importSpecifiers('const fields = ["from", "event"]; const shape = {"from": {"type": "string"}};')).toEqual([]);
    expect(importSpecifiers(`import x from 'static'; export {x}from'reexport'; import 'side-effect'; import('dynamic'); require('commonjs');`)).toEqual(['static', 'reexport', 'side-effect', 'dynamic', 'commonjs']);
  });
  it.each([
    ['tools/x.mjs', "export {readSwitch} from '../scripts/lib/flow-host/profile.mjs'"],
    ['scripts/lib/y.mjs', 'await import(`./flow-host/${n}`)'],
    ['bin/z.cjs', "require('../scripts/lib/flow-host')"],
    ['a.ts', "import x from './scripts/lib/flow-host/records.mjs'"],
  ])('flags %s', (path, text) => expect(scan([{ path, text }])).toEqual([path]));
  it('exempts only the two module and test directories', () => {
    expect(scan(prefixes.map((path) => ({ path: `${path}a.mjs`, text: 'flow-host' })))).toEqual([]);
  });
  it('records the fragment-built specifier boundary', () => {
    expect(scan([{ path: 'a.mjs', text: "['flow', 'host'].join('-')" }])).toEqual([]);
  });
  it('allows the exact manifest entry', () => expect(scan([{ path: manifestPath, text: manifestEntry }])).toEqual([]));
  it('detects a manifest import beside the entry', () => {
    expect(scan([{ path: manifestPath, text: `${manifestEntry}\nawait import('./flow-host/profile.mjs')` }])).toEqual([manifestPath]);
    expect(scan([{ path: manifestPath, text: `${manifestEntry}\nawait import('scripts/lib/flow-host/profile.mjs')` }])).toEqual([manifestPath]);
  });
  it('rejects the entry literals in another file', () => expect(scan([{ path: 'other.mjs', text: manifestEntry }])).toEqual(['other.mjs']));
  it('walks an injected temporary tree, including hidden paths and every code extension', () => {
    const repo = mkdtempSync(join(tmpdir(), 'flowhost-scan-'));
    try {
      for (const dir of ['.git', 'node_modules', '.hidden', 'nested']) mkdirSync(join(repo, dir));
      for (const path of ['.git/x.mjs', 'node_modules/x.mjs', '.hidden/x.tsx', 'nested/x.mts', 'x.cts', 'x.jsx', 'x.cjs', 'x.js', 'x.ts', 'x.mjs', 'x.json']) writeFileSync(join(repo, path), 'flow-host');
      const files = walk(repo, { readdirSync });
      expect(files.sort()).toEqual(['.hidden/x.tsx', 'nested/x.mts', 'x.cjs', 'x.cts', 'x.js', 'x.jsx', 'x.mjs', 'x.ts']);
      expect(scopedScanFiles(files, { VERIFY_SCAN_FILES: '["x.js"]' })).toEqual(['x.js']);
      expect(() => walk(join(repo, 'missing'), { readdirSync })).toThrow();
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });
});

it('outward-isolation', () => {
  const allowed = ['node:crypto', './canonical.mjs', './profile.mjs', './records.mjs'];
  for (const name of modules) {
    const source = readFileSync(join(root, prefixes[0], name), 'utf8');
    const imports = importSpecifiers(source);
    expect(imports.every((specifier) => allowed.includes(specifier)), name).toBe(true);
    expect(source, name).not.toMatch(/Date\.now|new Date\(\s*\)|process\.env|fetch\s*\(|node:fs|flow-engine|flow-v0-interim|review-job|daemon-rebuild|main-staleness|file-locks|scripts\/(?:conveyor|operations)\//);
  }
});

it('scanner-registration', () => {
  expect(selectScanTests({ changedFiles: ['scripts/conveyor/x.mjs'] }).scoped.map((entry) => entry.test)).toContain(testPath);
  // Outward isolation always reads every module, even when the caller scan is scoped.
  expect(selectScanTests({ changedFiles: ['scripts/lib/flow-host/profile.mjs'] }).scoped.map((entry) => entry.test)).toContain(testPath);
  expect(selectScanTests({ changedFiles: [testPath] }).widened.map((entry) => entry.test)).toContain(testPath);
});
