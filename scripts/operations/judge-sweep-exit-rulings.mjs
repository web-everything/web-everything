/** Exit-ruling presence selects PR detail; unreadable history never widens selection. */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function resolveExitRulingsPath({ readFile = readFileSync, home = homedir } = {}) {
    let settingsText;
    let configuredPath;
    try {
      settingsText = String(readFile(new URL('../settings/judge-sweep-stall.json', import.meta.url), 'utf8'));
    } catch (error) {
      if (error?.code !== 'ENOENT') return { errors: ['exit rulings settings unreadable'] };
    }
    if (settingsText !== undefined) {
      let settings;
      try { settings = JSON.parse(settingsText); }
      catch { return { errors: ['exit rulings settings invalid'] }; }
      const configured = settings?.judgeSweepStall?.exitRulingsPath;
      if (typeof configured !== 'string' || !configured.trim()) {
        return { errors: ['exit rulings settings invalid'] };
      }
      configuredPath = configured;
    }
    const path = configuredPath ?? join(home(), 'workspace/.operations/handoff/rulings-history.jsonl');
    return { path, errors: [] };
}

export function readExitRulingsText({ path, readFile = readFileSync } = {}) {
  if (path === undefined) {
    const resolved = resolveExitRulingsPath({ readFile });
    if (resolved.errors.length) return { errors: resolved.errors };
    path = resolved.path;
  }
  try { return { text: String(readFile(path, 'utf8')), errors: [] }; }
  catch { return { errors: ['exit rulings unreadable'] }; }
}

export function readExitRulingPrs({ path, readFile = readFileSync } = {}) {
  const result = readExitRulingsText({ path, readFile });
  if (result.errors.length) return { prs: new Set(), errors: result.errors };
  const text = result.text;
  const prs = new Set();
  let malformed = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { malformed++; continue; }
    if (!row || typeof row !== 'object' || Array.isArray(row)) { malformed++; continue; }
    const keys = [];
    if (Object.hasOwn(row, 'key')) keys.push(row.key);
    if (row.ruling && typeof row.ruling === 'object' && Object.hasOwn(row.ruling, 'key')) keys.push(row.ruling.key);
    let invalid = keys.length === 0;
    for (const key of keys) {
      if (typeof key !== 'string' || !key.trim()) { invalid = true; continue; }
      // History uses bare PR keys and the final exit-ruling suffix only.
      const match = /^review\.loop\.exit\.pr(\d+)(?:\.final)?$/.exec(key);
      if (!match || match[0] !== key) continue;
      const pr = Number(match[1]);
      if (Number.isSafeInteger(pr) && pr > 0) prs.add(pr);
      else invalid = true;
    }
    if (invalid) malformed++;
  }
  return { prs, errors: malformed ? [`exit rulings malformed lines: ${malformed}`] : [] };
}
