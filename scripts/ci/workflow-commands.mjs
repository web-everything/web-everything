/**
 * Conservative command segments for static workflow checks, not a shell evaluator.
 * Split before dropping echo: it exempts only that command, never its successors.
 * Keep echoes with substitutions, since those can execute commands themselves.
 * Inspect quoted/escaped command words too, while leaving quoted programs intact.
 * Complex shell text may over-report; this never executes it.
 */
export const workflowCommands = run => String(run ?? '').replace(/\\\r?\n/g, ' ')
  .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  .flatMap(line => line.split(/&&|\|\||[;|&]/)).map(command => command.trim())
  .map(command => command.replace(/(?:[^\s'"\\]|\\.|"[^"]*"|'[^']*')+/g, word => {
    const literal = word.replace(/['"\\]/g, '');
    return /\s/.test(literal) ? word : literal;
  }))
  .filter(command => command && (!/^echo\b/.test(command) || /\$\(|`/.test(command)));
