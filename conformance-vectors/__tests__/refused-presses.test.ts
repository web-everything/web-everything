import { describe, expect, it } from 'vitest';
import { asTheContractSays, cellsFollowed } from './refused-presses.js';

describe('how the refused links of several cells are pressed', () => {
  const cells = [2, 5, 7];

  it('presses each on a page of its own, and then on one page all of them in row order, twice over', () => {
    expect(asTheContractSays(cells)).toEqual([[2], [5], [7], [2, 5, 7, 2, 5, 7]]);
  });

  it('tells the part how often the page pressed the cell before, and gives every cell that it saw followed', () => {
    const told: number[] = [];
    const followed = cellsFollowed(cells, asTheContractSays, (before) => { told.push(before); return before > 0; });
    expect(told).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1]);
    expect([...followed]).toEqual(cells);
    expect([...cellsFollowed(cells, asTheContractSays, () => false)]).toEqual([]);
  });
});
