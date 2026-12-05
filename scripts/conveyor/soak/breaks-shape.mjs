/**
 * @file breaks-shape.mjs — the break-descriptor shape check for `breaks/index.mjs`'s directory discovery. Lives
 * OUTSIDE `breaks/` on purpose: that directory's own contents are directory-discovered (every `.mjs` file in it
 * is loaded as a break module), so a shape-check helper file sitting inside it would itself get picked up and
 * fail validation for having no default export. Also split out from `index.mjs` itself: `index.mjs` eagerly
 * loads every real break module at import time (top-level `await`), and some of those modules need a real
 * subprocess/env (the reason `vitest.soak.config.ts` isolates their own tests to a `forks` pool run) —
 * importing this file alone touches none of that, so a test can pull in just the validator (or feed it into
 * `loadModuleRegistry` against a throwaway fixture directory) safely under any vitest pool.
 *
 * A break module's default export shape (`breaks/index.mjs`'s header has the full field-by-field description):
 *   { id, title, card, fixedBy: { sha, where }, fixPresent: { marker } | { fixCommit } (or a grandfathered function), async run({ log }), judge(report) }
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { transformSync } from 'esbuild';
import ts from 'typescript';
import grandfather from './fixpresent-grandfather.json' with { type: 'json' };

const GRANDFATHER = new Set(grandfather);
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const SHA = /^[a-f0-9]{7,40}$/i;
const REQUIRED_BREAK_FIELDS = Object.freeze(['id', 'title', 'card', 'fixedBy', 'fixPresent', 'run', 'judge']);

/** Throws a loud, specific error when `mod` (the default export of `file`) is not a valid break shape; returns
 *  `mod` unchanged otherwise. */
export function validateBreakShape(mod, file) {
  if (!mod || typeof mod !== 'object' || Array.isArray(mod)) {
    throw new Error(`soak/breaks/${file}: default export must be an object (a break descriptor) — got ${Array.isArray(mod) ? 'an array' : typeof mod}`);
  }
  const missing = REQUIRED_BREAK_FIELDS.filter((k) => !(k in mod));
  if (missing.length) {
    throw new Error(`soak/breaks/${file}: default export is missing required field(s): ${missing.join(', ')} (need ${REQUIRED_BREAK_FIELDS.join(', ')})`);
  }
  if (typeof mod.id !== 'string' || !mod.id.trim()) throw new Error(`soak/breaks/${file}: "id" must be a non-empty string`);
  if (typeof mod.title !== 'string' || !mod.title.trim()) throw new Error(`soak/breaks/${file}: "title" must be a non-empty string`);
  if (typeof mod.card !== 'string' || !mod.card.trim()) throw new Error(`soak/breaks/${file}: "card" must be a non-empty string`);
  if (!mod.fixedBy || typeof mod.fixedBy !== 'object' || typeof mod.fixedBy.sha !== 'string' || typeof mod.fixedBy.where !== 'string') {
    throw new Error(`soak/breaks/${file}: "fixedBy" must be an object with string "sha" and "where"`);
  }
  const presence = mod.fixPresent;
  // Expanded cases use <break-id>/<case-id>; only the base break owns legacy permission.
  const legacy = typeof presence === 'function' && GRANDFATHER.has(mod.id.split('/')[0]);
  const declared = presence && typeof presence === 'object' && !Array.isArray(presence)
    && Object.keys(presence).length === 1
    && ((typeof presence.marker === 'string' && IDENTIFIER.test(presence.marker))
      || (typeof presence.fixCommit === 'string' && SHA.test(presence.fixCommit)));
  if (!legacy && !declared) throw new Error(`soak/breaks/${file}: "fixPresent" requires { marker: '<export>' } or { fixCommit: '<sha>' }; functions require a grandfathered id`);
  if (typeof mod.run !== 'function') throw new Error(`soak/breaks/${file}: "run" must be a function`);
  if (typeof mod.judge !== 'function') throw new Error(`soak/breaks/${file}: "judge" must be a function`);
  return mod;
}

/** Resolve declarations without executing the behaviour under test. IO is injectable for fixture trees.
 * Git evidence is local only, with bounded time/output. Unreadable or oversized evidence means absent:
 * restore the marker/history or request human review of the fix before admitting the break.
 */
export function resolveFixPresent(b, root, { git: injectedGit, readFile = readFileSync } = {}) {
  // Keep literal command prefixes at each call site so the push gate can pin them.
  // The fixture adapter preserves the existing (args, input) injection contract.
  const git = injectedGit === undefined ? execFileSync
    : (_command, args, options) => injectedGit(args.slice(2), options.input);
  const cwd = resolve(root), encoding = 'utf8', timeout = 5000, maxBuffer = 8 * 1024 * 1024;
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };
  validateBreakShape(b, `${b.id}.mjs`);
  if (typeof b.fixPresent === 'function') return Boolean(b.fixPresent(root));
  const { marker, fixCommit } = b.fixPresent;
  try {
    if (marker) {
      // Only inspect exported declarations; a comment/string mentioning a marker is not evidence.
      const files = String(git('git', ['-C', cwd, 'grep', '-l', '-w', '-e', marker, '--', '*.mjs', '*.js'],
        { cwd, encoding, timeout, maxBuffer, env }))
        .trim().split('\n').filter(Boolean);
      if (files.length > 1024) return false;
      let matches = 0;
      for (const file of files) {
        if (file.startsWith('/') || file.split('/').includes('..')) return false;
        const source = readFile(join(root, file), 'utf8');
        if (source.length > 1024 * 1024) return false;
        // Validate modern JavaScript without executing it. TypeScript supplies the AST
        // below, but its tolerant parser alone accepts invalid JS (e.g. type annotations).
        transformSync(source, { loader: 'js', target: 'esnext', format: 'esm', logLevel: 'silent' });
        const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
        if (ast.parseDiagnostics.length) return false;
        if (ast.statements.some(n => n.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
          && !n.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
          && (((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name?.text === marker)
            || (ts.isVariableStatement(n) && n.declarationList.declarations
              .some(d => ts.isIdentifier(d.name) && d.name.text === marker))))) matches++;
      }
      return matches === 1;
    }
    try {
      git('git', ['-C', cwd, 'merge-base', '--is-ancestor', fixCommit, 'HEAD'], { cwd, encoding, timeout, maxBuffer, env });
      return true;
    } catch { /* rebased fix */ }
    const patch = String(git('git', ['-C', cwd, 'show', '--pretty=format:', '--no-ext-diff', '--no-textconv', fixCommit, '--'],
      { cwd, encoding, timeout, maxBuffer, env }));
    const id = String(git('git', ['-C', cwd, 'patch-id', '--stable'],
      { cwd, encoding, timeout, maxBuffer, env, input: patch })).trim().split(/\s+/)[0];
    if (!id) return false;
    // Keep commit headers so patch-id receives distinct, identifiable commit patches.
    const history = git('git', ['-C', cwd, 'log', '--pretty=medium', '--no-ext-diff', '--no-textconv', '-p', 'HEAD', '--'],
      { cwd, encoding, timeout, maxBuffer, env });
    return String(git('git', ['-C', cwd, 'patch-id', '--stable'],
      { cwd, encoding, timeout, maxBuffer, env, input: history })).trim().split('\n')
      .some(line => line.trim().split(/\s+/)[0] === id);
  } catch { return false; }
}
