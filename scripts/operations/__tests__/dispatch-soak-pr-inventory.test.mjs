// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { URL } from 'node:url';
import ts from 'typescript';

const breaks = new URL('../../conveyor/soak/breaks/', import.meta.url);
const nameOf = node => node?.name?.text ?? node?.name?.escapedText;
const walk = (node, visit) => { visit(node); ts.forEachChild(node, child => { walk(child, visit); }); };
const property = (node, name) => node?.properties?.find(p => nameOf(p) === name);

describe('soak repair PR reader inventory', () => {
  it('every PR-backed CI-heal provider fixture injects readLivePr', () => {
    const violations = [];
    for (const file of readdirSync(breaks).filter(file => file.endsWith('.mjs') && !file.endsWith('.test.mjs'))) {
      const source = readFileSync(new URL(file, breaks), 'utf8');
      if (!/\b(defaultClaudeProvider|createDispatchSinks)\b/.test(source)) continue;
      const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const calls = [];
      let heal = false, suppliedPr = false;
      walk(tree, node => {
        if (ts.isPropertyAssignment(node)) {
          if (nameOf(node) === 'launchKind' && node.initializer.text === 'ci-heal') heal = true;
          if (nameOf(node) === 'pr' && node.initializer.kind !== ts.SyntaxKind.NullKeyword
            && node.initializer.getText(tree) !== 'undefined') suppliedPr = true;
        }
        if (ts.isShorthandPropertyAssignment(node) && nameOf(node) === 'pr') suppliedPr = true;
        if (ts.isCallExpression(node)) calls.push(node);
      });
      // Conservatively require explicit evidence throughout any break that supplies a PR for a heal.
      if (!heal || !suppliedPr) continue;
      for (const call of calls) {
        const callee = call.expression.name?.text ?? call.expression.text;
        const options = call.arguments[callee === 'defaultClaudeProvider' ? 1 : 0];
        if (callee !== 'defaultClaudeProvider' && callee !== 'createDispatchSinks') continue;
        // An injected provider owns its reader; its defaultClaudeProvider calls are checked separately.
        if (callee === 'createDispatchSinks' && property(options, 'provider')) continue;
        if (!property(options, 'readLivePr')) {
          violations.push(`${file}:${tree.getLineAndCharacterOfPosition(call.getStart(tree)).line + 1} ${callee} lacks readLivePr`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
