// @vitest-environment node
// @repo-scanning-test scope=files
import { describe, it, expect, afterEach, vi } from 'vitest';
import { hasUnclearedReviewLabel } from '../review-escalation.mjs';
import { runReviewLabelCli, buildVerdictComment } from '../../review-set-label.mjs';
import { createGhProvider } from '../review-label-provider.mjs';
import { labelRemovalArgs, assertSafeLabelRemovalArgv } from '../label-removals.mjs';
import { checkLabelRemovalWriters } from '../label-removal-writer-rule.mjs';
import { runGhSync, runGhCliPassthrough } from '../gh-throttle.mjs';

it('refuses computed operator-hold removals at the provider before executing any write', () => {
  const exec = vi.fn();
  const provider = createGhProvider({ exec });
  const liveLabels = ['hold:operator', 'hold:other', 'review:pending'];
  const remove = liveLabels.filter(label => label.startsWith('hold' + ':'));
  expect(() => provider.setLabels('fixture/project', 7, { remove })).toThrow(/operator hold/i);
  expect(exec).not.toHaveBeenCalled();
});

describe('operator hold runtime write boundary', () => {
  it.each([
    [['hold', 'operator'].join(':')], ['review:pending', 'HOLD:OPERATOR'],
    ['review:pending, hold:operator'], ['hold:operator,review:pending'],
    ['review:pending,"hold:operator"'], ['"HOLD:OPERATOR"'],
  ])('refuses the complete removal batch before a provider write: %j', (...remove) => {
    const exec = vi.fn();
    expect(() => createGhProvider({ exec }).setLabels('fixture/project', 7, { add: 'review:accepted', remove }))
      .toThrow(/operator hold/i);
    expect(exec).not.toHaveBeenCalled();
  });
  it('preserves safe removal argv and rejects malformed removal sets', () => {
    expect(labelRemovalArgs(['hold:card-batch', 'review:pending'])).toEqual([
      '--remove-label', 'hold:card-batch', '--remove-label', 'review:pending',
    ]);
    expect(labelRemovalArgs()).toEqual([]);
    for (const remove of [null, 'hold:operator', [null], [''], [{}]]) {
      expect(() => labelRemovalArgs(remove)).toThrow(/array of non-empty/);
    }
    const exec = vi.fn();
    createGhProvider({ exec }).setLabels('fixture/project', 7, { remove: ['review:pending'] });
    expect(exec.mock.calls[0][0]).toEqual(['pr', 'edit', '7', '--repo', 'fixture/project', '--remove-label', 'review:pending']);
  });
  it.each([
    ['pr', 'edit', '7', '--remove' + '-label', ['hold', 'operator'].join(':')],
    ['--repo=fixture/project', 'issue', 'edit', '7', '--remove-label=review:pending,HOLD:OPERATOR'],
    ['label', 'delete', 'hold:operator'],
    ['label', 'delete', '--yes', '--repo', 'fixture/project', 'hold:operator'],
    ['api', 'repos/fixture/project/issues/7/labels', '-XDELETE'],
    ['api', 'graphql', '-f', 'query=mutation { removeLabelsFromLabelable(input: {labelIds: ["L_hold"]}) { clientMutationId } }'],
  ])('refuses computed CLI and API removals before either gh transport: %j', (...argv) => {
    const exec = vi.fn(), spawn = vi.fn();
    expect(() => runGhSync(argv, { throttle: { exec } })).toThrow(/operator hold/i);
    expect(() => runGhCliPassthrough(argv, { spawn })).toThrow(/operator hold/i);
    expect(exec).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
  it('permits additive label API writes and label reads', () => {
    expect(() => assertSafeLabelRemovalArgv(['api', 'repos/fixture/project/issues/7/labels', '-XPOST', '-f', 'labels[]=hold:operator'])).not.toThrow();
    expect(() => assertSafeLabelRemovalArgv(['api', 'repos/fixture/project/issues/7/labels', '-XGET'])).not.toThrow();
  });
  it('treats removal-looking comment and edit-body values as data', () => {
    expect(() => assertSafeLabelRemovalArgv(['pr', 'comment', '7', '--body', '--remove-label=hold:operator'])).not.toThrow();
    expect(() => assertSafeLabelRemovalArgv(['pr', 'edit', '7', '--body', '--remove-label=hold:operator'])).not.toThrow();
  });
});

it('accepting an operator-held PR preserves the hold', () => {
  const head = 'a'.repeat(40), comments = [], output = [];
  let labels = ['hold:operator', 'review:changes', 'other'];
  const setLabels = vi.fn((_repo, _pr, { add, remove }) => {
    labels = [...new Set([...labels.filter(label => !remove.includes(label)), add])];
  });
  const provider = {
    readPrState: () => ({ state: 'OPEN', headRefOid: head, labels: [...labels], comments: [...comments], body: '' }),
    readComments: () => [...comments], readLabels: () => [...labels], setLabels,
    postComment: (_repo, _pr, body) => { comments.push({ body, author: { login: 'web-everything' } }); },
  };
  const stopped = new Error('fixture CLI exit');
  let code;
  const exit = vi.spyOn(process, 'exit').mockImplementation(value => { code = value; throw stopped; });
  try {
    runReviewLabelCli({ argv: ['7', '--repo=fixture/project', '--to=accepted'], defaultActor: 'test', usage: 'test', provider,
      buildComment: buildVerdictComment, successResult: result => ({ ok: true, ...result }),
      refusalResult: result => ({ ok: false, ...result }), emit: line => output.push(JSON.parse(line)),
      appendLedgerVerdict: () => ({ ok: true }), readGrantScope: () => null,
      fileApprovalPrevention: () => { throw Error('unexpected prevention filing'); }, findFiledApprovalPrevention: () => null,
    });
  } catch (error) { if (error !== stopped) throw error; }
  finally { exit.mockRestore(); }
  expect(code, JSON.stringify(output)).toBe(0);
  expect(setLabels).toHaveBeenCalledOnce();
  expect(labels).toEqual(['hold:operator', 'other', 'review:accepted']);
  expect(comments.some(comment => comment.body.includes(`<!-- reviewed-sha: ${head} -->`))).toBe(true);
  expect(hasUnclearedReviewLabel(labels)).toBe(true);
});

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
import ts from 'typescript';
import { scopedScanFiles, SCAN_ROOT_ENV, selectScanTests } from '../repo-scan-tests.mjs';
const allowed = new Set(['scripts/lib/review-escalation.mjs', 'scripts/lib/merge-gate-ci.mjs',
  'scripts/lib/drain-queue-safety.mjs', 'scripts/operations/operator-controls.mjs', 'scripts/operations/operator-controls-io.mjs',
  'scripts/lib/label-removals.mjs']);
// Source bytes enter through the module loader, like other imported fixtures. The scanner itself
// receives only a temporary repo root and never opens the real checkout or discovers a host cwd.
const sourceSnapshot = import.meta.glob([
  '../../**/*.{mjs,js,cjs,ts,mts,cts,sh,py,yml,yaml}', '../../../.github/**/*.{mjs,js,cjs,ts,mts,cts,sh,py,yml,yaml}',
  '../../../skills-src/**/*.{mjs,js,cjs,ts,mts,cts,sh,py,yml,yaml}',
  '!../../**/__tests__/**', '!../../**/__fixtures__/**', '!../../**/node_modules/**',
  '!../../conveyor/soak/breaks/**', '!../../**/*.{test,spec}.*',
  '!../../../skills-src/**/{__tests__,__fixtures__,node_modules}/**', '!../../../skills-src/**/*.{test,spec}.*',
], { query: '?raw', import: 'default', eager: true });
const sourceFiles = Object.fromEntries(Object.entries(sourceSnapshot).map(([path, body]) => [
  posix.normalize(`scripts/lib/__tests__/${path}`), body,
]));
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'operator-hold-scan-')); roots.push(root);
  mkdirSync(join(root, 'scripts')); mkdirSync(join(root, '.github')); mkdirSync(join(root, 'skills-src'));
  for (const [path, body] of Object.entries(files)) { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), body); }
  return root;
}
const removal = /--remove-label|\bremove\s*:|removeLabels|DELETE|\/labels\/|removeLabelsFromLabelable/;
function aliasedHoldRemovals(file, body) {
  const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) throw Error(`operator-hold scan: unparseable source ${file}; inspect before proceeding`);
  // Retain every assignment, including shadowed/reassigned names: uncertainty cannot clear taint.
  const aliases = new Map();
  const bind = (name, value) => {
    if (ts.isIdentifier(name)) aliases.set(name.text, [...(aliases.get(name.text) ?? []), value]);
    else ts.forEachChild(name, child => { bind(child, value); });
  };
  const walk = (node, visit) => { visit(node); ts.forEachChild(node, child => { walk(child, visit); }); };
  walk(source, node => {
    if (ts.isVariableDeclaration(node) && node.initializer) bind(node.name, node.initializer);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) bind(node.left, node.right);
    if (ts.isImportSpecifier(node) && node.propertyName?.text === 'OPERATOR_HOLD_LABEL') bind(node.name, node.propertyName);
  });
  const isHold = node => typeof node.text === 'string' && /hold:operator|OPERATOR_HOLD_LABEL/.test(node.text);
  const tainted = new Set(['OPERATOR_HOLD_LABEL']);
  const dependents = new Map();
  for (const [name, values] of aliases) for (const value of values) walk(value, node => {
    if (isHold(node)) tainted.add(name);
    if (ts.isIdentifier(node)) {
      if (!dependents.has(node.text)) dependents.set(node.text, new Set());
      dependents.get(node.text).add(name);
    }
  });
  // Set iteration visits newly added aliases too; cycles cannot erase taint or recurse forever.
  for (const name of tainted) for (const dependent of dependents.get(name) ?? []) tainted.add(dependent);
  const containsHold = node => isHold(node) || (ts.isIdentifier(node) && tainted.has(node.text))
    || !!ts.forEachChild(node, containsHold);
  const containsRemoval = node => {
    // Inspect each callback's operations separately, rather than conflating its whole body with its caller.
    if (ts.isFunctionLike(node)) return false;
    return (typeof node.text === 'string' && removal.test(node.text))
      || (ts.isPropertyAssignment(node) && removal.test(`${node.name.getText(source)}:`))
      || !!ts.forEachChild(node, containsRemoval);
  };
  const violations = [];
  walk(source, node => {
    const values = ts.isCallExpression(node) ? node.arguments
      : ts.isPropertyAssignment(node) ? [node.initializer]
        : ts.isArrayLiteralExpression(node) ? node.elements : [];
    if (values.length && containsRemoval(node) && values.some(containsHold)) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      violations.push(`${file}:${line + 1}: unauthorized operator hold reference/removal`);
    }
  });
  return violations;
}
// Break descriptors are test fixtures, alongside their *.soak.test.mjs wrappers; they are not daemon code.
function scan(root, env = {}) {
  const walk = path => readdirSync(join(root, path), { withFileTypes: true }).flatMap(e => {
    const file = `${path}/${e.name}`;
    if (e.isDirectory()) return /(?:^|\/)(?:__tests__|__fixtures__|node_modules)$/.test(file) || file === 'scripts/conveyor/soak/breaks' ? [] : walk(file);
    if (!e.isFile()) throw Error(`operator-hold scan: unreadable file type ${file}`);
    return /\.(?:mjs|js|cjs|ts|mts|cts|sh|py|ya?ml)$/.test(file) && !/\.(?:test|spec)\./.test(file) ? [file] : [];
  });
  return scopedScanFiles([...walk('scripts'), ...walk('.github'), ...walk('skills-src')], env).flatMap(file => {
    const body = readFileSync(join(root, file), 'utf8');
    const violations = body.split('\n').flatMap((line, i) => {
      if (!/hold:operator|OPERATOR_HOLD_LABEL/.test(line)) return [];
      return !allowed.has(file) || removal.test(line)
        ? [`${file}:${i + 1}: unauthorized operator hold reference/removal`] : [];
    });
    if (violations.length) return violations;
    const aliased = allowed.has(file) ? aliasedHoldRemovals(file, body) : [];
    return aliased.length ? aliased : checkLabelRemovalWriters(file, body);
  });
}
describe('operator hold no-remover guard', () => {
  it.each([
    "export function cleanup(labels, gh) { for (const label of labels.filter(l => l.startsWith('hold' + ':'))) gh(['pr', 'edit', '7', '--remove-label', label]); }",
    "const label = ['hold', 'operator'].join(':'); gh(['pr', 'edit', '7', '--remove-label', label]);",
    "gh(['pr', 'edit', '7', '--remove-label', getLabelsToRemove()]);",
    "gh(['pr', 'edit', '7', '--remove-label=other']);",
    "gh(['pr', 'edit', '7', '\\x2d\\x2dremove-label', computed]);",
    "provider.removeLabels(repo, pr, computed);",
    "gh(['api', 'graphql', '-f', 'query=mutation { removeLabelsFromLabelable(input: $input) { clientMutationId } }']);",
  ])('rejects an unguarded computed removal without relying on the hold name: %s', body => {
    expect(scan(tree({ 'scripts/lib/drain-merge-strategy.mjs': body }))).not.toEqual([]);
  });
  it('accepts guarded computed removals in new daemon callers', () => {
    expect(scan(tree({ 'scripts/lib/drain-merge-strategy.mjs':
      "import { labelRemovalArgs } from './label-removals.mjs'; gh(['pr', 'edit', '7', ...labelRemovalArgs(labels.filter(l => l.startsWith('hold' + ':')))]);" }))).toEqual([]);
  });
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
  it('rejects operator-hold aliases removed on later lines in every approved file', () => {
    for (const file of allowed) for (const body of [
      "const alias = OPERATOR_HOLD_LABEL;\ngh(['--remove-label', alias]);",
      "const alias = OPERATOR_HOLD_LABEL;\nconst second = alias;\nedit({\n  remove: [\n    second,\n  ],\n});",
      "const alias = OPERATOR_HOLD_LABEL;\nconst args = ['--remove-label', alias];\ngh(args);",
      "const second = alias;\nlet alias = OPERATOR_HOLD_LABEL;\nalias = 'ready-to-merge';\ngh(['--remove-label', second]);",
      "let alias;\nalias = OPERATOR_HOLD_LABEL;\nremoveLabelsFromLabelable({\n  labelIds: [alias],\n});",
      "const alias = 'hold:operator';\nrequest('DELETE',\n  `/labels/${alias}`);",
      "import { OPERATOR_HOLD_LABEL as alias } from './review-escalation.mjs';\nedit({ removeLabels: [alias] });",
    ]) {
      expect(scan(tree({ [file]: body })), `${file}: ${body}`).not.toEqual([]);
    }
    expect(() => scan(tree({ 'scripts/lib/review-escalation.mjs': 'const alias = OPERATOR_HOLD_LABEL;\nif (' })))
      .toThrow(/unparseable source/);
  });
  it('covers skill runtime snapshots and scoped selection, and fails closed without the skill tree', () => {
    const daemon = 'skills-src/conveyor/build-dispatch-daemon.mjs';
    const root = tree({ [daemon]: "gh(['--remove-label', 'hold:operator']);" });
    expect(scan(root)).toEqual([expect.stringMatching(/^skills-src\/conveyor\/build-dispatch-daemon.mjs:/)]);
    expect(scan(root, { VERIFY_SCAN_FILES: JSON.stringify([daemon]) })).toEqual(scan(root));
    expect(Object.hasOwn(sourceFiles, daemon)).toBe(true);
    const selection = selectScanTests({ changedFiles: [daemon] });
    expect(selection.scoped.map(entry => entry.test)).toContain('scripts/lib/__tests__/operator-hold-sticky.test.mjs');
    expect(selection.scopedFiles).toContain(daemon);
    rmSync(join(root, 'skills-src'), { recursive: true });
    expect(() => scan(root)).toThrow();
  });
  it('accepts only the approved readers/writers and scopes changed files', () => {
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
