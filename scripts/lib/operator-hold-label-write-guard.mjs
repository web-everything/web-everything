import ts from 'typescript';

const boundary = 'scripts/lib/operator-hold-label-write.mjs';
const rule = 'scripts/lib/operator-hold-label-write-guard.mjs';

/** Check removal construction, not label spelling: dynamic label values are checked at runtime. */
export function scanLabelRemovalBuilders(docs) {
  const findings = [];
  for (const { file, content } of docs) {
    if ([boundary, rule].includes(file) || /(?:__tests__|__fixtures__|\/soak\/breaks\/)|\.(?:test|spec)\./.test(file)) continue;
    if (!/--remove-label|removeLabels|\\[ux]/.test(content)) continue;
    const report = line => findings.push({
      message: `${file}:${line}: label removal must use labelRemovalArgs from ${boundary}`,
      descriptor: { id: 'operator-hold-label-write', file, line },
    });
    if (!/\.(?:mjs|js|cjs|ts)$/.test(file)) {
      // The one Python writer invokes the same checked transport CLI. Match the
      // complete call, not an import or comment elsewhere that could mask a bypass.
      const routed = /subprocess\.run\(\["node", "scripts\/lib\/gh-throttle\.mjs",[^\]]*\]/g;
      const remaining = content.replace(routed, text => text.replace(/[^\n]/g, ' '));
      remaining.split('\n').forEach((line, i) => {
        if (/--remove-label|removeLabelsFromLabelable/.test(line)) report(i + 1);
      });
      continue;
    }
    const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    if (source.parseDiagnostics.length) { report(1); continue; }
    const visit = node => {
      // Comments and prose mentioning flags are not executable argv. Exact flag
      // tokens, including --flag=value, cannot be constructed outside the boundary.
      const text = ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text : '';
      const flag = /^--remove-label(?:=|$)/.test(text);
      const graphql = /\bremoveLabelsFromLabelable\s*\(/.test(text);
      const call = ts.isCallExpression(node) && /^(?:removeLabels|removeLabelsFromLabelable)$/.test(
        ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text
          : ts.isElementAccessExpression(node.expression) && ts.isStringLiteralLike(node.expression.argumentExpression)
            ? node.expression.argumentExpression.text : node.expression.getText(source));
      if (flag || graphql || call) report(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}
