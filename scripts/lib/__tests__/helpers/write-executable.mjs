/**
 * @file scripts/lib/__tests__/helpers/write-executable.mjs
 * @description Write an executable test fixture that is safe to exec at once.
 * WRITE-EXECUTABLE-FIXTURE-1 invariant:
 * "The parent never opens the executable fixture for writing; a synchronous child writes and chmods it, and successful child completion precedes execution; child failure propagates."
 * Suspected cause of the Linux ETXTBSY flake (not reproduced): a sibling thread's fork inherited a
 * write descriptor from a multi-threaded vitest worker. A short-lived child writes the fixture and
 * exits before execution, removing that suspected path without proving it caused the observed failure.
 */
import { execFileSync } from 'node:child_process';

const WRITE = "const fs=require('node:fs');const p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(0));fs.chmodSync(p,0o755);";

export function writeExecutableSync(file, content) {
  execFileSync(process.execPath, ['-e', WRITE, file], { input: content });
}
