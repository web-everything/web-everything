/**
 * Names a script uses without declaring or importing them. Such a name fails only when its line runs, so a path no test
 * reaches keeps the fault. The TypeScript checker resolves the names, including types used as runtime values.
 * No type of any value is judged, and comments are not read.
 */
import { createRequire } from 'node:module';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

// What Node gives every file, and what it gives a CommonJS file on top. `.js` here may be either.
// Explicit so test-runner globals and a browser hosting the checker cannot widen the Node environment.
const NODE = [
  'process', 'Buffer', 'global', 'setImmediate', 'clearImmediate', 'console',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone',
  'URL', 'URLSearchParams', 'URLPattern', 'TextEncoder', 'TextDecoder', 'atob', 'btoa',
  'AbortController', 'AbortSignal', 'DOMException', 'QuotaExceededError',
  'Event', 'EventTarget', 'CustomEvent', 'MessageEvent', 'CloseEvent', 'ErrorEvent',
  'BroadcastChannel', 'MessageChannel', 'MessagePort', 'Blob', 'File', 'fetch', 'FormData',
  'Headers', 'Request', 'Response', 'WebSocket', 'crypto', 'Crypto', 'CryptoKey', 'SubtleCrypto',
  'ReadableStream', 'ReadableStreamDefaultReader', 'ReadableStreamBYOBReader', 'ReadableStreamBYOBRequest',
  'ReadableByteStreamController', 'ReadableStreamDefaultController', 'WritableStream',
  'WritableStreamDefaultController', 'WritableStreamDefaultWriter', 'TransformStream',
  'TransformStreamDefaultController', 'ByteLengthQueuingStrategy', 'CountQueuingStrategy',
  'TextEncoderStream', 'TextDecoderStream', 'CompressionStream', 'DecompressionStream',
  'performance', 'Performance', 'PerformanceEntry', 'PerformanceMark', 'PerformanceMeasure',
  'PerformanceObserver', 'PerformanceObserverEntryList', 'PerformanceResourceTiming',
  'navigator', 'Navigator', 'localStorage', 'sessionStorage', 'Storage', 'WebAssembly',
].filter(name => Object.hasOwn(globalThis, name));
const COMMONJS = ['require', 'module', 'exports', '__dirname', '__filename'];
// What the workflow runtime hands to the scripts it runs.
const WORKFLOW = ['agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow'];
// These scripts send functions to Playwright pages. Permit only the browser names each one uses.
const BROWSER = new Map([
  ['scripts/design-refs.mjs', ['window']],
  ['scripts/dev/render-check.mjs', ['document', 'window', 'getComputedStyle']],
]);
// This function is serialized and executed with --input-type=commonjs, outside its enclosing ES module.
const SERIALIZED_COMMONJS = new Map([
  ['scripts/operations/urgent-verify.mjs', 'superviseCommand'],
]);

const BATCH = 100;

/** A script of `scripts/`. Test files are left out: the test run reads every line it needs from them. */
export const isCheckedScript = file => /^scripts\/.*\.(?:mjs|cjs|js)$/.test(file)
  && !/(?:^|\/)(?:__tests__|__fixtures__|node_modules)\/|\.(?:test|spec)\./.test(file);

function given(file) {
  return new Set([
    ...NODE,
    ...(file.endsWith('.mjs') ? [] : COMMONJS),
    ...(file.startsWith('scripts/workflows/') ? WORKFLOW : []),
    ...(BROWSER.get(file) ?? []),
  ]);
}

/**
 * @param {string} root the tree
 * @param {string[]} files paths from `root`
 * @returns {{file: string, line: number, name: string}[]}
 */
export function findUndeclaredNames(root, files, { readFile } = {}) {
  if (!files.length) return [];
  const ts = createRequire(import.meta.url)('typescript');
  const notFound = new Set(Object.values(ts.Diagnostics)
    .filter(({ message }) => message.startsWith('Cannot find name'))
    .map(({ code }) => code));
  notFound.add(18004); // A shorthand property with no value in scope.
  notFound.add(2693); // A type-only name used as a runtime value has no runtime declaration.
  const options = {
    allowJs: true, checkJs: true, noEmit: true, noResolve: true, skipLibCheck: true, types: [],
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, lib: ['lib.esnext.d.ts'],
    libReplacement: false, // Use TypeScript's own libraries without probing parent trees for replacements.
    // Each file has its own names, also one without an import: else one script's declaration would stand for another's.
    moduleDetection: ts.ModuleDetectionKind.Force,
  };
  const host = ts.createCompilerHost(options);
  host.jsDocParsingMode = ts.JSDocParsingMode.ParseNone;
  // Imported names are declarations for this check; their types and packages are irrelevant.
  // noResolve stops adding dependencies but still probes for them unless resolution is disabled here.
  host.resolveModuleNames = names => names.map(() => undefined);
  host.resolveTypeReferenceDirectives = names => names.map(() => undefined);
  if (readFile) host.readFile = readFile;
  // The libraries are read once for all batches.
  const libraries = new Map();
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (path, ...rest) => {
    if (!path.endsWith('.d.ts')) {
      const source = read(path, ...rest);
      if (source) {
        // Diagnostics must judge names even under @ts-nocheck, @ts-ignore or @ts-expect-error.
        // Clearing parsed directives preserves offsets, line endings, strings and all other comments.
        source.checkJsDirective = undefined;
        source.commentDirectives = undefined;
        source.libReferenceDirectives = [];
        source.hasNoDefaultLib = false;
      }
      return source;
    }
    if (!libraries.has(path)) libraries.set(path, read(path, ...rest));
    return libraries.get(path);
  };
  const found = [];
  // A checker keeps what it worked out about every file it judged: one program for all of them runs out of memory.
  for (let from = 0; from < files.length; from += BATCH) {
    const batch = files.slice(from, from + BATCH);
    const program = ts.createProgram(batch.map(file => join(root, file)), options, host);
    for (const file of batch) {
      const source = program.getSourceFile(join(root, file));
      if (!source) throw new Error(`the checker did not read ${file}`);
      const known = given(file);
      const names = new Map();
      const report = (start, name) => { if (!known.has(name)) names.set(start, name); };
      for (const { code, start, length } of program.getSemanticDiagnostics(source)) {
        if (!notFound.has(code)) continue;
        const name = source.text.slice(start, start + length);
        report(start, name);
      }
      if (file.endsWith('.mjs')) {
        const checker = program.getTypeChecker();
        const visit = (node, serialized = false) => {
          if (ts.isFunctionDeclaration(node) && node.parent === source
            && node.name && node.name.text === SERIALIZED_COMMONJS.get(file)) serialized = true;
          if (ts.isIdentifier(node) && ['require', 'module', 'exports'].includes(node.text)) {
            const parent = node.parent;
            const shorthand = ts.isShorthandPropertyAssignment(parent) && parent.name === node;
            const reference = shorthand || (!ts.isDeclarationName(node) && ts.isInExpressionContext(node)
              && !(ts.isPropertyAccessExpression(parent) && parent.name === node));
            if (reference) {
              if (serialized) names.delete(node.getStart(source));
              else {
                // Resolve in lexical scope: getSymbolAtLocation(module) can return the synthetic export-assignment
                // symbol even when a real local `module` exists. Synthetic declarations are expressions or a file.
                const symbol = checker.resolveName(node.text, node, ts.SymbolFlags.Value, false);
                if (!symbol?.declarations?.some(declaration => ts.isDeclaration(declaration))) report(node.getStart(source), node.text);
              }
            }
          }
          ts.forEachChild(node, child => visit(child, serialized));
        };
        visit(source);
      }
      for (const [start, name] of [...names].sort(([a], [b]) => a - b)) {
        found.push({ file, line: source.getLineAndCharacterOfPosition(start).line + 1, name });
      }
    }
  }
  return found;
}

/** The standards gate: null scans the tree; a supplied list reads only its existing script files. */
export function checkUndeclaredNames(root, files = null, io = {}) {
  const scripts = (files ?? (existsSync(join(root, 'scripts'))
    ? readdirSync(join(root, 'scripts'), { recursive: true }).map(file => `scripts/${String(file).split(sep).join('/')}`) : []))
    .filter(file => isCheckedScript(file) && existsSync(join(root, file)) && statSync(join(root, file)).isFile());
  return findUndeclaredNames(root, scripts, io).map(({ file, line, name }) => ({
    message: `${file}:${line} uses \`${name}\`, which is neither declared nor imported — the line throws when it runs`,
    descriptor: { kind: 'undeclared-name', file },
  }));
}
