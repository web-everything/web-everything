/**
 * The lines as the shell joins them: one that ends in an odd number of backslashes goes on in the next one, but a comment
 * ends with its line. Where a `#` can begin a comment or stand in quotes, both readings are kept.
 */
const shellLines = run => {
  const lines = [];
  let open = [''];
  for (const line of String(run ?? '').split(/\r?\n/)) {
    const goesOn = /\\*$/.exec(line)[0].length % 2 === 1;
    const read = open.map(before => before + (goesOn ? line.slice(0, -1) : line));
    const comment = goesOn && /(?:^|[\s;&|()`])#/.test(line);
    if (!goesOn || comment) lines.push(...read);
    open = goesOn ? [...(comment ? [''] : []), ...read] : [''];
  }
  return [...lines, ...open];
};

/**
 * Conservative command segments for static workflow checks, not a shell evaluator.
 * Split before dropping echo: it exempts only that command, never its successors.
 * Keep echoes with substitutions, since those can execute commands themselves.
 * Inspect quoted/escaped command words too, while leaving quoted programs intact.
 * Complex shell text may over-report; this never executes it.
 */
export const workflowCommands = run => shellLines(run).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  .flatMap(line => line.split(/&&|\|\||[;|&]/)).map(command => command.trim())
  .map(command => command.replace(/(?:[^\s'"\\]|\\.|"[^"]*"|'[^']*')+/g, word => {
    const literal = word.replace(/['"\\]/g, '');
    return /\s/.test(literal) ? word : literal;
  }))
  .filter(command => command && (!/^echo\b/.test(command) || /\$\(|`/.test(command)));
