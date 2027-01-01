/**
 * run-in-group.mjs — `node run-in-group.mjs <limitMs> <callerPid> <file> [args…]`: run a command in its own process
 * group and end the WHOLE group at the limit, on a stop signal, or when the caller is gone. An exec timeout stops only
 * the direct child; a `gh` that is a wrapper would leave the process below it waiting, free to send the call later.
 * The group's first process is this file again (`--lead`): it starts the command inside the group, watches the runner
 * and keeps the same limit, so the group ends too when the runner is killed outright and can do nothing itself. Once the
 * command has ended, the leader hands its exit code to the runner over a pipe of their own and ends the group, itself
 * included, in every case: there is no moment at which only the runner could still do it.
 * Nothing of the group is left once this has ended. Exit 124: the limit, or the runner, the leader or the command was
 * ended before its answer was in, so the call may have arrived.
 */
import { spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lead = process.argv[2] === '--lead';
const [limit, caller, file, ...args] = process.argv.slice(lead ? 3 : 2);
const ANSWER_FD = 3; // leader to runner: the command's exit code. The command itself does not get it.
const callerGone = () => process.ppid !== Number(caller);
let child;
// The leader is inside the group it ends; the runner is outside and ends the leader's.
const endGroup = () => { try { if (child?.pid) process.kill(-(lead ? process.pid : child.pid), 'SIGKILL'); } catch { /* already gone */ } };
const stop = () => { endGroup(); process.exit(124); };
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, stop);
if (callerGone()) process.exit(1); // nothing is started for a caller that has already ended
child = lead
  ? spawn(file, args, { stdio: 'inherit' })
  : spawn(process.execPath, [fileURLToPath(import.meta.url), '--lead', limit, String(process.pid), file, ...args], { detached: true, stdio: ['inherit', 'inherit', 'inherit', 'pipe'] });
let answer = '';
if (!lead) child.stdio?.[ANSWER_FD]?.on('data', (part) => { answer += part; });
const timer = setTimeout(() => {
  process.stderr.write(`call ended at its time limit of ${limit} ms\n`);
  process.exitCode = 124;
  endGroup();
}, Number(limit));
const watch = setInterval(() => { if (callerGone()) stop(); }, 25);
const done = () => { clearTimeout(timer); clearInterval(watch); };
// Both steps are synchronous, so nothing can come between them; the runner may be gone, and the group ends all the same.
const answerAndEnd = (code) => {
  done();
  try { writeSync(ANSWER_FD, `${code}\n`); } catch { /* no runner is left to read it */ }
  endGroup();
};
child.on('error', (error) => {
  process.stderr.write(`${error.message}\n`);
  if (lead) return answerAndEnd(127);
  done();
  process.exitCode = 127;
});
// Ended by a signal: no exit code, and the call may have arrived.
if (lead) child.on('exit', (code) => answerAndEnd(code ?? 124));
// `close` comes after the leader has ended and its answer was read to the end.
else child.on('close', () => {
  done();
  endGroup();
  // No code from the leader: it was ended from outside, so how the call went is not known.
  process.exitCode ||= /^\d+\n$/.test(answer) ? Number(answer) : 124;
});
