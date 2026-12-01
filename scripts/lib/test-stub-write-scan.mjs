/**
 * exec-stub-writer (proposed hermetic-tests rule): test code that writes a file it will execute must use
 * writeExecutableSync from scripts/lib/__tests__/helpers/write-executable.mjs. Only a short-lived child
 * writes/chmods the executable; renaming a written inode does not prevent Linux ETXTBSY.
 *
 * Static per-file ratchet, NOT a migration: inline literal octal executable modes on writeFile[Sync], and
 * executable chmod[Sync] targets also written/copied in the same file, may not exceed the baseline. Compare
 * trimmed argument text (copyFileSync uses its destination). Comments/string/template text are not code;
 * template interpolations are. Only // stub-write-ok: <at least 10 characters> on the call line or previous
 * line opts out. Variable modes, aliases and shell chmod remain outside this literal-call rule.
 *
 * Scan tracked .mjs/.js/.ts/.tsx tests, __tests__ helpers and scripts/conveyor/soak/breaks, except node_modules,
 * bun-trial and this detector's test. A decrease is allowed. Missing/unreadable/malformed evidence refuses.
 * Regenerate: node scripts/lib/test-stub-write-scan.mjs --write-baseline
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { checkBaseline } from './exec-output-guard.mjs';
import { readGit } from './proc-read.mjs';

export const BASELINE_PATH = 'scripts/test-stub-write-baseline.json';
export const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const SELF = 'scripts/lib/__tests__/test-stub-write-scan.test.mjs';
const WRITER = 'writeExecutableSync from scripts/lib/__tests__/helpers/write-executable.mjs';

function unparenthesize(node) {
  while (node && ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

function literalString(node) {
  const value = unparenthesize(node);
  return value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) ? value.text : null;
}

/** Whether a repo-relative tracked path is inside this rule's source boundary. */
export function isStubWriteSource(file) {
  return file !== SELF && !/(?:^|\/)(?:node_modules|bun-trial)\//.test(file)
    && /\.(?:mjs|js|ts|tsx)$/.test(file)
    && (/\.test\.(?:mjs|js|ts|tsx)$/.test(file) || /(?:^|\/)__tests__\//.test(file)
      || file.startsWith('scripts/conveyor/soak/breaks/'));
}

/** Find executable stub-writing calls in source text; reject a partial or oversized parse. */
export function findStubWrites(source, filename = 'source.ts') {
  if (typeof source !== 'string') throw new Error(`${filename}: source-unreadable; expected source text`);
  if (Buffer.byteLength(source) > MAX_SOURCE_BYTES) {
    throw new Error(`${filename}: source-too-large; split the source or request human review before admitting it`);
  }
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true,
    filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (tree.parseDiagnostics.length) throw new Error(`${filename}: source-malformed; repair the source before scanning`);
  const calls = [];
  const written = new Set();
  const exemptions = new Set();
  const lineAt = pos => tree.getLineAndCharacterOfPosition(pos).line + 1;
  function comments(ranges) {
    for (const c of ranges ?? []) {
      if (c.kind !== ts.SyntaxKind.SingleLineCommentTrivia) continue;
      const reason = /^\/\/\s*stub-write-ok:\s*(.*?)\s*$/.exec(source.slice(c.pos, c.end))?.[1];
      if (reason?.length >= 10) exemptions.add(lineAt(c.pos));
    }
  }
  function visit(node) {
    comments(ts.getLeadingCommentRanges(source, node.pos));
    comments(ts.getTrailingCommentRanges(source, node.end));
    if (ts.isCallExpression(node)) {
      const expression = unparenthesize(node.expression);
      const name = ts.isIdentifier(expression) ? expression.text
        : ts.isPropertyAccessExpression(expression) ? expression.name.text
        : ts.isElementAccessExpression(expression) ? literalString(expression.argumentExpression) : null;
      if (['writeFileSync', 'writeFile', 'copyFileSync', 'chmodSync', 'chmod'].includes(name)) {
        const target = node.arguments[name === 'copyFileSync' ? 1 : 0]?.getText(tree).trim();
        if (target && ['writeFileSync', 'writeFile', 'copyFileSync'].includes(name)) written.add(target);
        calls.push({ node, name, target });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  const executable = value => {
    const node = unparenthesize(value);
    return node && ts.isNumericLiteral(node)
      && /^0[oO][0-7](?:_?[0-7])*$/.test(node.getText(tree)) && (Number(node.getText(tree).replaceAll('_', '')) & 0o111) !== 0;
  };
  return calls.filter(({ node, name, target }) => {
    const line = lineAt(node.getStart(tree));
    if (exemptions.has(line) || exemptions.has(line - 1)) return false;
    if (name === 'chmodSync' || name === 'chmod') return written.has(target) && executable(node.arguments[1]);
    if (name !== 'writeFileSync' && name !== 'writeFile') return false;
    const options = unparenthesize(node.arguments[2]);
    return options && ts.isObjectLiteralExpression(options) && options.properties.some(p => ts.isPropertyAssignment(p)
      && (ts.isComputedPropertyName(p.name) ? literalString(p.name.expression)
        : ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null) === 'mode' && executable(p.initializer));
  }).map(({ node }) => ({ line: lineAt(node.getStart(tree)), kind: 'exec-stub-writer', text: node.getText(tree) }));
}

const relativePath = file => typeof file === 'string' && file.length > 0 && !/[:\\\x00-\x1f]/.test(file)
  && file.split('/').every(part => part !== '' && part !== '.' && part !== '..');

/** Walk tracked sources, or an explicitly supplied inventory; all IO can be injected. */
export function scanStubWrites(root, io = {}) {
  const files = Object.hasOwn(io, 'files') ? io.files : (io.listFiles ? io.listFiles()
    : readGit(['ls-files', '-z'], { cwd: root, timeout: 30_000 }).split('\0').filter(Boolean));
  if (!Array.isArray(files) || files.some(file => !relativePath(file))) throw new Error('inventory-malformed; supply repo-relative source paths');
  const read = io.read ?? (file => readFileSync(resolve(root, file), 'utf8'));
  const counts = {};
  const findings = {};
  for (const file of [...new Set(files)].filter(isStubWriteSource).sort()) {
    let source;
    try { source = read(file); } catch (cause) { throw new Error(`${file}: source-unreadable; restore readable evidence before scanning`, { cause }); }
    const hits = findStubWrites(source, file);
    if (hits.length) { counts[file] = hits.length; findings[file] = hits; }
  }
  return { counts, findings };
}

/** Validate the positive-integer path baseline BEFORE scanning, then apply the shared non-growth ratchet. */
export function checkStubWriteBaseline(root, io = {}) {
  const read = io.read ?? (file => readFileSync(resolve(root, file), 'utf8'));
  let raw;
  try { raw = read(BASELINE_PATH); } catch (cause) { throw new Error(`${BASELINE_PATH}: baseline-unreadable; restore the baseline before scanning`, { cause }); }
  let baseline;
  try {
    baseline = JSON.parse(raw);
    if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline)
      || Object.entries(baseline).some(([file, n]) => !relativePath(file) || !Number.isSafeInteger(n) || n <= 0)) {
      throw new Error('expected an object mapping repo-relative paths to positive safe integers');
    }
  } catch (cause) { throw new Error(`${BASELINE_PATH}: baseline-malformed; restore a valid baseline before scanning`, { cause }); }
  const { counts, findings } = scanStubWrites(root, io);
  const verdict = checkBaseline(counts, baseline);
  const message = verdict.regressions.flatMap(({ file, count, allowed }) => findings[file].map(hit =>
    `${file}:${hit.line}: exec-stub-writer (${count} > baseline ${allowed}); use ${WRITER}`)).join('\n');
  return { counts, findings, baseline, ...verdict, message };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.slice(2).join(' ') !== '--write-baseline') throw new Error('Usage: node scripts/lib/test-stub-write-scan.mjs --write-baseline');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const { counts } = scanStubWrites(root);
  writeFileSync(resolve(root, BASELINE_PATH), `${JSON.stringify(counts, null, 2)}\n`);
  console.log(`${Object.values(counts).reduce((sum, n) => sum + n, 0)} stub-write sites in ${Object.keys(counts).length} files (baseline written)`);
}
