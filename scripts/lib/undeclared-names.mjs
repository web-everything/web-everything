/**
 * Names a script uses without declaring or importing them. Such a name fails only when its line runs, so a path no test
 * reaches keeps the fault. The TypeScript checker resolves the names; only its "cannot find name" answers are taken,
 * no type of any value is judged, and comments are not read.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';

const NOT_FOUND = new Set([2304, 2552, 2580, 2584, 2591, 2662, 2663, 18004]);
// What Node gives every file, and what it gives a CommonJS file on top. `.js` here may be either.
const NODE = ['process', 'Buffer', 'global', 'setImmediate', 'clearImmediate'];
const COMMONJS = ['require', 'module', 'exports', '__dirname', '__filename'];
// What the workflow runtime hands to the scripts it runs.
const WORKFLOW = ['agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow'];

const BATCH = 100;

/** A script of `scripts/`. Test files are left out: the test run reads every line it needs from them. */
export const isCheckedScript = file => /^scripts\/.*\.(?:mjs|cjs|js)$/.test(file)
  && !/(?:^|\/)(?:__tests__|__fixtures__|node_modules)\/|\.(?:test|spec)\./.test(file);

function given(file) {
  return new Set([
    ...NODE,
    ...(file.endsWith('.mjs') ? [] : COMMONJS),
    ...(file.startsWith('scripts/workflows/') ? WORKFLOW : []),
  ]);
}

/**
 * @param {string} root the tree
 * @param {string[]} files paths from `root`
 * @returns {{file: string, line: number, name: string}[]}
 */
export function findUndeclaredNames(root, files) {
  if (!files.length) return [];
  const ts = createRequire(import.meta.url)('typescript');
  const options = {
    allowJs: true, checkJs: true, noEmit: true, noResolve: true, skipLibCheck: true, types: [],
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'],
    // Each file has its own names, also one without an import: else one script's declaration would stand for another's.
    moduleDetection: ts.ModuleDetectionKind.Force,
  };
  const host = ts.createCompilerHost(options);
  host.jsDocParsingMode = ts.JSDocParsingMode.ParseNone;
  // The libraries are read once for all batches.
  const libraries = new Map();
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (path, ...rest) => {
    if (!path.endsWith('.d.ts')) return read(path, ...rest);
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
      for (const { code, start, length } of program.getSemanticDiagnostics(source)) {
        if (!NOT_FOUND.has(code)) continue;
        const name = source.text.slice(start, start + length);
        if (!known.has(name)) found.push({ file, line: source.getLineAndCharacterOfPosition(start).line + 1, name });
      }
    }
  }
  return found;
}
