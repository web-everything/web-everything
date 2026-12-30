import { describe, expect, it } from 'vitest';
import { microtasksRun } from '../microtasks.js';

/** Hands a change to a part that draws in the given way, looks as a driver does, and looks again once it has drawn. */
async function look(later: (draw: () => void) => void) {
  let drawn = false;
  const done = new Promise<void>((resolve) => { later(() => { drawn = true; resolve(); }); });
  const waited = performance.now();
  while (performance.now() - waited < 30); // so that a timer and a frame are due by now
  await microtasksRun();
  const inTurn = drawn;
  await done;
  return { inTurn, drawn };
}
const nested = (depth: number, draw: () => void) => { queueMicrotask(() => { if (depth > 1) nested(depth - 1, draw); else draw(); }); };

describe('the way a driver looks at the end of a turn', () => {
  it.each<[string, (draw: () => void) => void]>([
    ['at once', (draw) => draw()],
    ['in a microtask', (draw) => queueMicrotask(draw)],
    ['after a promise', (draw) => { void Promise.resolve().then(() => null).then(draw); }],
    ['in the last microtask that counts, the 1,000th in a row', (draw) => nested(1000, draw)],
  ])('sees a part that draws %s', async (_, later) => {
    expect(await look(later)).toEqual({ inTurn: true, drawn: true });
  });

  it.each<[string, (draw: () => void) => void]>([
    ['in a timeout of 0', (draw) => { setTimeout(draw, 0); }],
    ['in the next frame', (draw) => { requestAnimationFrame(() => draw()); }],
    ['on a message to itself', (draw) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => { port1.close(); draw(); };
      port2.postMessage(null);
    }],
    ['in the microtask after that, the 1,001st in a row', (draw) => nested(1001, draw)],
    ['in a timeout that a microtask sets', (draw) => queueMicrotask(() => { setTimeout(draw, 0); })],
  ])('does not see a part that draws %s, though that is due', async (_, later) => {
    expect(await look(later)).toEqual({ inTurn: false, drawn: true });
  });
});
