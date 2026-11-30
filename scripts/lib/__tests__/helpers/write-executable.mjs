/**
 * @file scripts/lib/__tests__/helpers/write-executable.mjs
 * @description Write an executable test fixture that is safe to exec at once. In a multi-threaded vitest
 * worker, a descriptor opened for writing here can be inherited by a sibling thread's fork, and Linux then
 * refuses the exec with ETXTBSY. A short-lived child does the write, so this process never holds one.
 */
import { execFileSync } from 'node:child_process';

const WRITE = "const fs=require('node:fs');const p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(0));fs.chmodSync(p,0o755);";

export function writeExecutableSync(file, content) {
  execFileSync(process.execPath, ['-e', WRITE, file], { input: content });
}
