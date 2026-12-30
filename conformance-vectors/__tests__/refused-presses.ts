/**
 * How the drivers of the record parts press the links that a part refuses, for the logic models: each on a page of its
 * own, and then all of them twice on one page, as the contracts say of `linkTargets`.
 */

/** The cells pressed on each page, in order. */
export type Runs = (cells: number[]) => number[][];

export const eachOnItsOwnPage: Runs = (cells) => cells.map((cell) => [cell]);
export const asTheContractSays: Runs = (cells) => [...eachOnItsOwnPage(cells), [...cells, ...cells]];

/** The cells of which a driver sees an address opened. `opens` is the part: it is told how often this page pressed the cell before. */
export function cellsFollowed(cells: number[], runs: Runs, opens: (before: number) => boolean): Set<number> {
  const followed = new Set<number>();
  for (const page of runs(cells)) {
    page.forEach((cell, at) => {
      if (opens(page.slice(0, at).filter((other) => other === cell).length)) followed.add(cell);
    });
  }
  return followed;
}
