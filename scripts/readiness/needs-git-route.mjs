// Routes test files that spawn git to local execution: Forge's synced copy has no .git, so such tests fail there
// ("fatal: not a git repository") and turn verify red for unrelated PRs. Pure and side-effect free; the caller
// supplies readFile. Wiring into heavy-admission's decideRemote is a separate one-line follow-up.
import { readFileSync, statSync, realpathSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep, posix } from 'node:path';

export const NEEDS_GIT_REASON = 'needs-git';
const MAX_BYTES = 1024 * 1024;

// This lightweight lexer cannot distinguish regex literals from division. A slash outside a string
// or definite comment, or an interpolated template, makes a graph proof unproven before it can hide
// a dependency. Direct detection retains the original text in that case, preferring extra Git evidence.
const stripComments = (t, {requireProof = false} = {}) => {
  let uncertain = false;
  const code = t.replace(/('(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|`(?:\\[\s\S]|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n\r\u2028\u2029]*|\//g, (m, str) => {
    if (m === '/' || (str?.startsWith('`') && str.includes('${'))) {
      if (requireProof) throw new Error('source-lexing-unproven');
      uncertain = true;
      return m;
    }
    return str ?? ' ';
  });
  return uncertain ? t : code;
};
// A test spawns git when it reaches child_process (any import form or alias) AND names git as an executable:
// a quoted git / git-path literal or a shell string starting with git. Mocked spawns without a child_process
// import, comments and prose are not flagged. A declared helper matches an import specifier by basename only.
const CHILD = /\b(?:node:)?child_process\b/;
const GIT_LITERAL = /(['"`])(?:[^'"`\n]*\/)?git(?:\s[^'"`\n]*)?\1|(['"`])git\s/;

export function sourceNeedsGit(text, { helpers = [] } = {}) {
  if (typeof text !== 'string' || !text) return false;
  const code = stripComments(text);
  if (CHILD.test(code) && GIT_LITERAL.test(code)) return true;
  return helpers.some(h => new RegExp(`from\\s*['"][^'"]*${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`).test(code));
}

// Positional (non-flag) arguments after the vitest/test:unit invocation. Values of known valued flags are skipped.
// Includes the test-name options: their value is a name pattern, never a file filter (so `-t package.json` names no file).
const VALUED = new Set(['--config', '-c', '--root', '-r', '--dir', '--project', '--reporter',
  '-t', '--testNamePattern', '--test-name-pattern', '--exclude', '--shard', '--pool', '--environment', '--outputFile', '--output-file', '--mode', '--workspace', '--runner', '--typecheck.tsconfig']);
export function testFilterArgs(argv) {
  if (!Array.isArray(argv)) return [];
  let rest;
  if (argv[0] === 'npm' && argv[1] === 'run' && /^test:/.test(argv[2] ?? '')) {
    const dd = argv.indexOf('--');
    rest = dd < 0 ? [] : argv.slice(dd + 1);
  } else if (argv[0] === 'vitest' && (argv[1] === 'run' || argv[1] === 'related')) rest = argv.slice(2);
  else if (argv[0] === 'npx' && argv[1] === 'vitest' && (argv[2] === 'run' || argv[2] === 'related')) rest = argv.slice(3);
  else return [];
  const out = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (typeof a !== 'string') continue;
    if (a.startsWith('-')) { if (VALUED.has(a)) i++; continue; }
    out.push(a);
  }
  return out;
}

// Default reader: only regular files inside cwd (symlinks resolved), at most MAX_BYTES; anything else throws.
function containedRead(cwd) {
  const root = realpathSync(cwd);
  return (p) => {
    const real = realpathSync(resolve(root, p));
    const rel = relative(root, real);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error('outside-root');
    const st = statSync(real);
    if (!st.isFile() || st.size > MAX_BYTES) throw new Error('not-readable-file');
    return readFileSync(real, 'utf8');
  };
}

// Only filters naming a readable test file are judged; directory, glob, substring and unfiltered selections are
// unresolved and stay remote (no over-routing). The wiring follow-up should expand them via forge-test-selection.
export function routeNeedsGit({ argv, cwd = process.cwd(), readFile, declared = [], helpers = [] } = {}) {
  const read = readFile ?? containedRead(cwd);
  const hits = [];
  for (const file of testFilterArgs(argv)) {
    if (declared.includes(file)) { hits.push(file); continue; }
    // R807: fail closed. An unreadable file, a directory, a glob or an out-of-root path cannot be proven git-free, so it routes local.
    try { if (sourceNeedsGit(read(file), { helpers })) hits.push(file); } catch (e) { if (e?.code !== 'ENOENT' || /[*?[\]{}]/.test(file)) hits.push(file); } // a plain absent name stays remote (substring filter; documented gap)
  }
  return hits.length ? { local: true, reason: NEEDS_GIT_REASON, files: hits } : { local: false };
}

// Bundle transport only: a vitest selection whose files cannot ALL be proven git-free (no filter, a directory, a glob,
// a substring) may still spawn git, and the git-less snapshot would fail it ("not a git repository"). Such a run ships
// the bundle instead of guessing. Network/real-origin tests are not detectable here and stay a local-only concern.
// Vitest keeps a test file when its lower-cased root-relative path CONTAINS the filter, OR contains the filter re-based on
// the root (`relative(root, filter)`: absolute paths, `./`, `x/../`). So a readable filter can also select other files
// (`pure.test.mjs` selects `nested/prefix-pure.test.mjs`). To prove the whole selection we list the code files under cwd
// (never node_modules/.git; symlinked directories ARE followed, as vitest's glob does) and scan every one whose path
// contains either form. Bounded: an overflow (also a symlink cycle) or an unreadable directory throws, which the caller
// treats as unproven. Options that move vitest's root or project set (--dir, --root, --workspace, --project, --config)
// are unproven outright: the filter is then matched against a root this scan does not know.
const CODE_FILE = /\.[cm]?[jt]sx?$/i;
const SKIP_DIRS = new Set(['node_modules', '.git']);
const MAX_WALK_ENTRIES = 200000;
export function listCodeFiles(cwd) {
  const out = [];
  let seen = 0;
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const e of readdirSync(join(cwd, rel), { withFileTypes: true })) {
      if (++seen > MAX_WALK_ENTRIES) throw new Error('walk-too-large');
      const path = rel ? `${rel}/${e.name}` : e.name;
      let isDir = e.isDirectory();
      if (e.isSymbolicLink()) { try { isDir = statSync(join(cwd, path)).isDirectory(); } catch { continue; } } // a dangling link selects nothing
      if (isDir) { if (!SKIP_DIRS.has(e.name)) stack.push(path); }
      else if (CODE_FILE.test(e.name)) out.push(path);
    }
  }
  return out;
}
const fold = (s) => s.normalize('NFC').toLowerCase();
const ROOT_OPTIONS = new Set(['--dir', '--root', '-r', '--workspace', '--project', '--config', '-c']);
const movesRoot = (argv) => argv.some((a) => typeof a === 'string' && a.startsWith('-') && ROOT_OPTIONS.has(a.split('=')[0]));

// Bundle-only graph proof. Each git literal must reach child_process through its OWN dependencies;
// sibling modules cannot supply each other's evidence. Reverse edges propagate status through cycles.
function transitiveGitScan({cwd, readFile, helpers}) {
  const root = readFile ? resolve(cwd) : realpathSync(cwd);
  const modules = new Map();
  const resolveModule = p => {
    let id, text;
    if (readFile) {
      id = posix.normalize(relative(root, resolve(root, p)).split(sep).join('/'));
    } else {
      const real = realpathSync(resolve(root, p));
      id = relative(root, real).split(sep).join('/');
    }
    if (!id || id === '..' || id.startsWith('../') || isAbsolute(id)) throw new Error('outside-root');
    if (modules.has(id)) return modules.get(id);
    if (readFile) text = readFile(id);
    else {
      const file = resolve(root, id), st = statSync(file);
      if (!st.isFile() || st.size > MAX_BYTES) throw new Error('not-readable-file');
      text = readFileSync(file, 'utf8');
    }
    if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('not-readable-file');
    if (modules.size >= 400) throw new Error('import-scan-too-large');
    return {id, text};
  };
  const dependency = (importer, specifier) => {
    const path = posix.join(posix.dirname(importer), specifier);
    // Node require, ESM and Vitest do not share extension/directory resolution rules. Without a
    // loader proof, never choose a possibly harmless sibling over the module actually executed.
    if (!CODE_FILE.test(path)) throw new Error('import-loader-unproven');
    return resolveModule(path);
  };
  const visit = resolved => {
    if (modules.has(resolved.id)) return modules.get(resolved.id);
    const code = stripComments(resolved.text, {requireProof: true});
    const node = {...resolved, parents: new Set(), child: CHILD.test(code), git: GIT_LITERAL.test(code),
      direct: sourceNeedsGit(resolved.text, {helpers})};
    modules.set(node.id, node); // visiting set also breaks cycles
    const specifiers = [];
    // Module export names may be strings. Consume each whole string (including escaped quotes and
    // semicolons) so names such as 'from' cannot be mistaken for the from clause or hide its edge.
    // Match side-effect imports first so a missing semicolon cannot swallow them into a later from clause.
    // A braced clause must be followed by from immediately; a local export must not consume the next import.
    // Braces and stars delimit the keyword without whitespace in compact declarations.
    const staticImport = /\bimport\s*(['"])([^'"\n]+)\1|\b(?:import|export)\b\s*[^;'"`{}]*?(?:\{(?:[^}'"`]|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")*\}\s*|(?:'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")\s*)?\bfrom\s*(['"])([^'"\n]+)\3/y;
    const dynamicImport = /\b(?:import|require)\s*\(\s*([^)]*)\)/y;
    // Only these unmatched forms are proven non-edges. Any other loader use may hide an
    // alias or an unsupported call/declaration, so it must stop the graph proof.
    const importMeta = /\bimport\s*\.\s*meta\b/y;
    const localExport = /\bexport\b\s*(?:(?:const|let|var|function|async|class|default)\b|\{(?:[^}'"`]|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*")*\}(?!\s*from\b))/y;
    // Consume whole strings before finding keywords, using the same quoted-token grammar as
    // stripComments. Sticky matches can only start at those code positions, never inside a label
    // or module export name. Keep finding keywords independently of how much a clause consumes.
    for (const token of code.matchAll(/'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|`(?:\\[\s\S]|[^`\\])*`|\b(import|export|require|createRequire)\b/g)) {
      if (!token[1]) continue;
      if (token[1] === 'createRequire') throw new Error('import-unproven');
      staticImport.lastIndex = dynamicImport.lastIndex = token.index;
      const declaration = staticImport.exec(code);
      if (declaration) specifiers.push(declaration[2] ?? declaration[4]);
      const call = dynamicImport.exec(code);
      if (call) {
        const literal = /^(['"])([^'"\n]*)\1\s*$/.exec(call[1]);
        if (!literal) throw new Error('import-nonliteral');
        specifiers.push(literal[2]);
      }
      if (!declaration && !call) {
        importMeta.lastIndex = localExport.lastIndex = token.index;
        if (!importMeta.test(code) && !localExport.test(code)) throw new Error('import-unproven');
      }
    }
    for (const specifier of specifiers) {
      // Escapes may encode the relative prefix itself; do not mistake such an edge for a bare import.
      if (specifier.includes('\\')) throw new Error('import-escape-unproven');
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) continue;
      visit(dependency(node.id, specifier)).parents.add(node);
    }
    return node;
  };
  return file => {
    visit(resolveModule(file));
    const queue = [...modules.values()].filter(node => node.child);
    for (let i = 0; i < queue.length; i++) {
      for (const parent of queue[i].parents) {
        if (!parent.child) { parent.child = true; queue.push(parent); }
      }
    }
    return [...modules.values()].some(node => node.direct || node.git && node.child);
  };
}
// A caller that injects readFile is exercising a fake file system, so it supplies its own listFiles (default: none).
export function selectionUnproven({ argv, cwd = process.cwd(), readFile, listFiles, helpers = [] } = {}) {
  const files = testFilterArgs(argv);
  const isVitest = (argv?.[0] === 'npx' ? argv[1] : argv?.[0]) === 'vitest' || (argv?.[0] === 'npm' && /^test:/.test(argv[2] ?? ''));
  if (!isVitest) return false;
  if (argv.includes('related')) return true; // the filters are sources, not the tests they select
  if (argv.some((a) => typeof a === 'string' && (a === '--changed' || a.startsWith('--changed=')))) return true; // selected by a git diff, which the snapshot cannot compute
  if (!files.length) return true;
  let scan;
  try { scan = transitiveGitScan({cwd, readFile, helpers}); } catch { return true; }
  // Fail closed: an unreadable name (including an absent one) is a vitest substring filter that may select a git-using
  // test elsewhere, so it is unproven. (routeNeedsGit keeps absent plain names remote: it routes local, this only bundles.)
  if (movesRoot(argv)) return true;
  // A readable filter is still a substring filter: every other file whose path contains it is selected too, so each of
  // those is scanned as well. A listing failure (too many entries, unreadable directory) is unproven.
  let all;
  const list = () => (all ??= (listFiles ?? (readFile ? () => [] : () => listCodeFiles(cwd)))(cwd).map((p) => [p, fold(p)]));
  return files.some((f) => {
    try {
      if (scan(f)) return true;
      const rebased = relative(resolve(cwd), resolve(cwd, f)).split(sep).join('/');
      const needles = [fold(f), fold(rebased)].filter((n) => !n.startsWith('..'));
      if (needles.some((n) => !n)) return true;
      return list().some(([p, folded]) => needles.some((n) => folded.includes(n)) && scan(p));
    } catch { return true; }
  });
}
