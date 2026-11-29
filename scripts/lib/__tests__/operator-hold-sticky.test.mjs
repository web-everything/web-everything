// @vitest-environment node
// @repo-scanning-test scope=files
import { describe, it, expect, afterEach } from 'vitest';
import { hasUnclearedReviewLabel } from '../review-escalation.mjs';

describe('operator hold merge refusal', () => {
  for (const objects of [false, true]) for (const allowPending of [false, true]) {
    it(`refuses every held label set (objects=${objects}, allowPending=${allowPending})`, () => {
      const other = ['review:pending', 'review:changes', 'review:human', 'review:accepted'];
      for (let mask = 0; mask < 16; mask++) {
        const labels = ['hold:operator', ...other.filter((_, i) => mask & (1 << i))];
        expect(hasUnclearedReviewLabel(objects ? labels.map(name => ({ name })) : labels, { allowPending })).toBe(true);
      }
    });
  }
  it('preserves the historical four-label powerset and non-array behaviour', () => {
    const other = ['review:pending', 'review:changes', 'review:human', 'review:accepted'];
    for (const allowPending of [false, true]) for (let mask = 0; mask < 16; mask++) {
      const labels = other.filter((_, i) => mask & (1 << i));
      const expected = labels.includes('review:human') || (!allowPending && labels.includes('review:pending'))
        || (!labels.includes('review:accepted') && labels.includes('review:changes'));
      expect(hasUnclearedReviewLabel(labels, { allowPending })).toBe(expected);
    }
    for (const labels of [null, undefined, {}]) expect(hasUnclearedReviewLabel(labels)).toBe(false);
  });
});


import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { scopedScanFiles, SCAN_ROOT_ENV } from '../repo-scan-tests.mjs';
const allowed = new Set(['scripts/lib/review-escalation.mjs', 'scripts/lib/merge-gate-ci.mjs',
  'scripts/lib/drain-queue-safety.mjs', 'scripts/operations/operator-controls.mjs', 'scripts/operations/operator-controls-io.mjs']);
// Source bytes enter through the module loader, like other imported fixtures. The scanner itself
// receives only a temporary repo root and never opens the real checkout or discovers a host cwd.
const sourceSnapshot = import.meta.glob([
  '../../**/*.{mjs,js,cjs,sh,py,yml,yaml}', '../../../.github/**/*.{mjs,js,cjs,sh,py,yml,yaml}',
  '!../../**/__tests__/**', '!../../**/__fixtures__/**', '!../../**/node_modules/**',
  '!../../conveyor/soak/breaks/**', '!../../**/*.{test,spec}.*',
], { query: '?raw', import: 'default', eager: true });
const sourceFiles = Object.fromEntries(Object.entries(sourceSnapshot).map(([path, body]) => [
  posix.normalize(`scripts/lib/__tests__/${path}`), body,
]));
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'operator-hold-scan-')); roots.push(root);
  mkdirSync(join(root, 'scripts')); mkdirSync(join(root, '.github'));
  for (const [path, body] of Object.entries(files)) { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), body); }
  return root;
}
// Break descriptors are test fixtures, alongside their *.soak.test.mjs wrappers; they are not daemon code.
function scan(root, env = {}) {
  const walk = path => readdirSync(join(root, path), { withFileTypes: true }).flatMap(e => {
    const file = `${path}/${e.name}`;
    if (e.isDirectory()) return /(?:^|\/)(?:__tests__|__fixtures__|node_modules)$/.test(file) || file === 'scripts/conveyor/soak/breaks' ? [] : walk(file);
    if (!e.isFile()) throw Error(`operator-hold scan: unreadable file type ${file}`);
    return /\.(?:mjs|js|cjs|sh|py|ya?ml)$/.test(file) && !/\.(?:test|spec)\./.test(file) ? [file] : [];
  });
  return scopedScanFiles([...walk('scripts'), ...walk('.github')], env).flatMap(file => {
    const lines = readFileSync(join(root, file), 'utf8').split('\n');
    return lines.flatMap((line, i) => {
      if (!/hold:operator|OPERATOR_HOLD_LABEL/.test(line)) return [];
      return !allowed.has(file) || /--remove-label|\bremove\s*:|removeLabels|DELETE|\/labels\/|removeLabelsFromLabelable/.test(line)
        ? [`${file}:${i + 1}: unauthorized operator hold reference/removal`] : [];
    });
  });
}
describe('operator hold no-remover guard', () => {
  it.each([
    ['scripts/bad.mjs', "gh(['--remove-label', 'hold:operator'])"],
    ['scripts/bad.js', "gh(['--remove-label', OPERATOR_HOLD_LABEL])"],
    ['scripts/bad.cjs', "const label = 'hold:operator'; edit({ remove: [label] })"],
    ['.github/workflows/bad.yml', 'run: gh pr edit --remove-label hold:operator'],
    ['scripts/bad.sh', 'gh pr edit --remove-label hold:operator'],
    ['scripts/bad.py', "label = 'hold:operator'"],
    ['scripts/lib/review-escalation.mjs', "removeLabels: [OPERATOR_HOLD_LABEL]"],
    ['scripts/lib/merge-gate-ci.mjs', "DELETE /labels/hold:operator"],
  ])('rejects the removal/reference in %s', (file, body) => {
    expect(scan(tree({ [file]: body }))).toHaveLength(1);
  });
  it('accepts only the five approved readers/writer and scopes changed files', () => {
    const root = tree(Object.fromEntries([...allowed].map(f => [f, "const label = 'hold:operator';"])));
    expect(scan(root)).toEqual([]);
    const bad = tree({ 'scripts/a.mjs': "const label = 'hold:operator'", 'scripts/b.sh': "echo 'hold:operator'" });
    expect(scan(bad, { VERIFY_SCAN_FILES: '["scripts/b.sh"]' })).toEqual([expect.stringMatching(/^scripts\/b.sh:/)]);
  });
  it('fails closed on an unreadable source snapshot', () => {
    const root = tree({}); rmSync(join(root, '.github'), { recursive: true });
    expect(() => scan(root)).toThrow();
  });
  it('checks the injected repository snapshot using the same guard as the negative fixtures', () => {
    for (const path of allowed) expect(Object.hasOwn(sourceFiles, path), `${path}: snapshot keys ${Object.keys(sourceSnapshot).slice(0, 8).join(', ')}`).toBe(true);
    const root = process.env[SCAN_ROOT_ENV] ?? tree(sourceFiles);
    expect(scan(root, process.env)).toEqual([]);
  });
});
