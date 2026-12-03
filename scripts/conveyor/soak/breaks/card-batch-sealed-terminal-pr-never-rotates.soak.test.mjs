import b from './card-batch-sealed-terminal-pr-never-rotates.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';
defineBreakTest(b);

it('pins every fixture Git command against same-count raw push substitutions', () => {
  const file = 'scripts/conveyor/soak/breaks/card-batch-sealed-terminal-pr-never-rotates.mjs';
  const source = readFileSync(new URL('./card-batch-sealed-terminal-pr-never-rotates.mjs', import.meta.url), 'utf8');
  const { entries } = JSON.parse(readFileSync(new URL('../../../push-gate-allowlist.json', import.meta.url), 'utf8'));
  const entry = entries[file];
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);

  // Parse the real fixture as inert data; never execute the substituted push.
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const calls = [];
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
      && (node.expression.text === 'git'
        || (['exec', 'execFileSync'].includes(node.expression.text)
          && node.arguments[0] && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === 'git'))) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  expect(calls).toHaveLength(entry.sites);
  for (const call of calls) {
    const mutated = source.slice(0, call.getStart(tree))
      + "execFileSync('git', ['push', 'origin', head])" + source.slice(call.end);
    expect(findRawPushes(mutated, file)).toHaveLength(entry.sites);
    expect(() => findRawPushes(mutated, file, entry.commands)).toThrow(/command .*not pinned/);
  }
});
