#!/usr/bin/env node
/**
 * Spec UNKNOWN-PREFIX-SCAN-PARITY
 * Judge nonterminal items using deliveryLocusForScope on the loader's own scope.
 * Parse errors, loader errors and missing records each block clearance. Never
 * re-normalize the record scope or treat incomplete evidence as a clean scan.
 */
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import matter from '../lib/front-matter.cjs';
import { isTerminalStatus } from '../lib/backlog-status.cjs';
import { deliveryLocusForScope } from '../lib/repo-profile.mjs';

/** Fresh process per corpus: the loader captures WE_BACKLOG_DIR at import. */
function loadLoaderRecords(dir, basenames, {
  childModulePath = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/_data/backlog.js'), timeout = 60000,
} = {}) {
  const scratch = mkdtempSync(join(tmpdir(), 'ups-load-'));
  try {
    // Keep corpus-sized data out of argv (including the inline module source).
    const input = join(scratch, 'basenames.json');
    writeFileSync(input, JSON.stringify(basenames));
    const output = join(scratch, 'records.json');
    const env = { ...process.env, WE_BACKLOG_DIR: resolve(dir), WE_BACKLOG_INDEX: '0' };
    delete env.WE_BACKLOG_INDEX_DIR;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { readFileSync, writeFileSync } from 'node:fs';
      import { pathToFileURL } from 'node:url';
      const m = await import(pathToFileURL(${JSON.stringify(childModulePath)}).href);
      const load = m.loadBacklogScoped || m.default?.loadBacklogScoped;
      const records = (await load(JSON.parse(readFileSync(process.argv[2], 'utf8'))))
        .map(r => ({ key: r.id, status: r.status, scope: r.scope }));
      writeFileSync(process.argv[1], JSON.stringify({ records }));
    `, output, input], { env, cwd: dir, stdio: 'ignore', timeout, killSignal: 'SIGKILL' });
    if (child.error || child.status !== 0) throw new Error('loader child failed');
    const envelope = JSON.parse(readFileSync(output, 'utf8'));
    if (!Array.isArray(envelope?.records)) throw new Error('invalid loader envelope');
    return envelope.records;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

/** Virtual input stays isolated; corpusDir is used only by the real filesystem CLI. */
export function scanUnknownPrefixes(records, { loadRecords, corpusDir, ...transport } = {}) {
  const parsedFiles = [], failures = [], flagged = [], terminal = [], ignored = [];
  const parseErrors = new Set();
  for (const entry of records) {
    try { matter(entry.text, {}); } catch { parseErrors.add(entry); }
  }
  let scratch, loaded, loaderError = false;
  try {
    const names = records.map(r => basename(r.file));
    if (new Set(names).size !== names.length) throw new Error('duplicate basenames');
    if (!corpusDir) {
      scratch = mkdtempSync(join(tmpdir(), 'ups-core-'));
      for (const entry of records) writeFileSync(join(scratch, basename(entry.file)), entry.text);
    }
    loaded = (loadRecords || ((dir, files) => loadLoaderRecords(dir, files, transport)))(corpusDir || scratch, names);
    if (!Array.isArray(loaded) || loaded.some(r => !r || typeof r.key !== 'string' || !r.key)) {
      throw new Error('invalid loader records');
    }
  } catch { loaderError = true; }
  finally { if (scratch) rmSync(scratch, { recursive: true, force: true }); }
  const byKey = new Map(loaderError ? [] : loaded.map(r => [r.key, r]));
  for (const entry of records) {
    const { file } = entry;
    const id = basename(file, '.md').split('-')[0];
    // Spec UNKNOWN-PREFIX-SCAN-PARITY: parse wins; no record is never clearance.
    const record = byKey.get(basename(file, '.md'));
    const reason = parseErrors.has(entry) ? 'parse' : loaderError ? 'loader-error' : !record ? 'loader-skipped' : null;
    if (reason) { failures.push({ file, id, reason }); continue; }
    parsedFiles.push(file);
    if (!Array.isArray(record.scope)) { ignored.push({ file, id, reason: 'non-array-scope' }); continue; }
    const { unknown } = deliveryLocusForScope(record.scope);
    if (unknown?.length) (isTerminalStatus(record.status) ? terminal : flagged).push({ file, id, status: record.status, unknown });
  }
  parsedFiles.sort();
  return { cleared: !failures.length && !flagged.length && parsedFiles.length === records.length,
    files: records.length, parsed: parsedFiles.length, parsedFiles, failures, flagged, terminal, ignored };
}

/** IO boundary: unreadable inputs and invalid invocation refuse with an operator-visible reason. */
export function runUnknownPrefixScan(argv, {
  list = readdirSync, read, write = line => process.stdout.write(line), writeErr = line => process.stderr.write(line),
  ...loaderOptions
} = {}) {
  if (argv.length !== 1 || !argv[0]) { writeErr('unknown-prefix-scan: invalid-input: expected <backlogDir>\n'); return 1; }
  try {
    const records = list(argv[0]).filter(file => /^[^/\\]+\.md$/.test(file)).sort()
      .map(file => { const path = join(argv[0], file); return { file: path, text: read ? read(path) : readFileSync(path, 'utf8') }; });
    const result = scanUnknownPrefixes(records, { ...loaderOptions,
      corpusDir: list === readdirSync && !read ? resolve(argv[0]) : undefined });
    write(`${JSON.stringify(result, null, 2)}\n`);
    return result.cleared ? 0 : 1;
  } catch (error) { writeErr(`unknown-prefix-scan: input-unreadable: ${String(error.message || error)}\n`); return 1; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runUnknownPrefixScan(process.argv.slice(2));
}
