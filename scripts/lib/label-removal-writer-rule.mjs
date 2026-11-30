/** check:standards rule: raw label-removal builders must live at the runtime refusal boundary. */
import ts from 'typescript';

export function checkLabelRemovalWriters(file, body) {
  if (file === 'scripts/lib/label-removals.mjs' || file === 'scripts/lib/label-removal-writer-rule.mjs'
    || /(?:^|\/)(?:__tests__|__fixtures__|node_modules)\//.test(file)
    || file.startsWith('scripts/conveyor/soak/breaks/') || /\.(?:test|spec)\./.test(file)) return [];
  const message = line => `${file}:${line}: raw label removal must use labelRemovalArgs (operator hold write boundary)`;
  if (!/\.(?:mjs|cjs|js|ts|mts|cts)$/.test(file)) {
    return body.split('\n').flatMap((line, i) => /--remove-label|removeLabelsFromLabelable/.test(line) ? [message(i + 1)] : []);
  }
  const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true,
    /\.(?:ts|mts|cts)$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) return [`${file}:1: label removal scan cannot parse source`];
  const lines = new Set();
  const inspect = node => {
    // StringLiteral.text is decoded: escapes cannot hide a raw flag. Comments are not code.
    const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
      ? node.text : '';
    const rawFlag = text.includes('--remove-label');
    const rawApi = /removeLabelsFromLabelable|deleteLabel\s*\(/.test(text);
    const rawCall = ts.isCallExpression(node) && /^(?:removeLabels|removeLabelsFromLabelable|deleteLabel)$/.test(
      ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText(source));
    if (rawFlag || rawApi || rawCall) lines.add(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    ts.forEachChild(node, inspect);
  };
  inspect(source);
  return [...lines].map(message);
}
