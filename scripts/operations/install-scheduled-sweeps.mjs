#!/usr/bin/env node
/**
 * Card 106 — install command for the scheduled sweeps. DEFAULT OFF: with no flag it only prints the plan.
 *   --apply  writes the selected plists (--pass=<name> selects one) into ~/Library/LaunchAgents (never overwrites an existing file).
 *   --pass=agy-usage-reader selects the half-hour agy usage reader.
 *   --check reads only: MISSING/DRIFT lines, exit 1; current files, exit 0; argument/read errors, exit 2.
 * It NEVER runs launchctl; it prints the `launchctl bootstrap` lines for the operator to run (or not).
 * The write loop lives in `applyInstallPlan` (scheduled-sweep.mjs) so those guarantees are unit-tested.
 */
import * as fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installPlan, applyInstallPlan } from './scheduled-sweep.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const apply = process.argv.includes('--apply');
const pass = process.argv.find(arg => arg.startsWith('--pass='))?.slice(7);
const home = homedir();
if (process.argv.includes('--check')) {
  try {
    if (apply) throw Error('--check cannot be combined with --apply');
    const plan = installPlan({ repoRoot, nodePath: process.execPath, home, pass });
    // Reading the directory distinguishes missing installs from unreadable evidence.
    try { fs.readdirSync(dirname(plan.files[0].path)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const verdicts = [];
    for (const file of plan.files) {
      try {
        if (!fs.readFileSync(file.path).equals(Buffer.from(file.xml))) verdicts.push(`DRIFT ${file.pass}`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        verdicts.push(`MISSING ${file.pass}`);
      }
    }
    // Emit only after every read succeeds: operational errors have no partial stdout verdict.
    for (const verdict of verdicts) console.log(verdict);
    process.exitCode = verdicts.length ? 1 : 0;
  } catch (error) {
    console.error(String(error.message).replace(/[\x00-\x1f\x7f]/g, ' '));
    process.exitCode = 2;
  }
} else {
const plan = installPlan({ repoRoot, nodePath: process.execPath, home, apply, pass });
const { wrote, skipped } = applyInstallPlan({ plan, fs, home });
for (const p of skipped) console.log(`skip (exists): ${p}`);
for (const p of wrote) console.log(`wrote ${p}`);
if (!apply) console.log('DRY PLAN (default off). Re-run with --apply to write these plists:\n' + plan.files.map((f) => `  ${f.path}`).join('\n'));
console.log('Then load them yourself, one at a time:\n' + plan.commands.map((c) => `  ${c}`).join('\n'));
}
