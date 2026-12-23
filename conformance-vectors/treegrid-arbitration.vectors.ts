/**
 * Behavioral conformance-vector suite — `treegrid-arbitration` (#1461, the #1411 ruling).
 *
 * Treegrid is a hierarchy projection on the Data Grid, not a new block — the single net-new behaviour is
 * the **Right/Left arbitration** between hierarchy expand/collapse and grid cell-movement. These vectors
 * judge only the **observable** outcome (the focused row's `aria-expanded`, the active cell's position)
 * through the platform surface — never impl internals — so any treegrid impl is checkable against the rule.
 *
 * The rule, with focus in the HIERARCHY COLUMN: Right on a COLLAPSED parent expands it; Right on an
 * already-expanded parent (or a leaf) moves to the next cell; Left on an EXPANDED parent collapses it; Left on
 * a collapsed/leaf row moves to the previous cell. In every other column Right and Left only move one cell.
 * The hierarchy column is the one whose cells show the nesting and hold the expand control. The seed step
 * names it with `hierarchyCol` (column 0 without it), and the driver MUST build the grid so: set that column, or put the
 * expand control in it. (APG lets the arrows expand and collapse when a ROW has focus. This grid focuses cells only, so the
 * cell in the hierarchy column takes the row's part.) `cols` is the number of columns to seed; without it, two
 * are enough. The driver (downstream #899/#091) seeds a hierarchy, focuses a cell, presses
 * the key, and reads the result through ARIA + the active-cell position.
 */
import type { ConformanceVectorSuite } from './schema.js';

export const treegridArbitrationSuite: ConformanceVectorSuite = {
  standard: 'treegrid-arbitration',
  contract: '@webeverything/contracts/data-grid',
  vectors: [
    {
      id: 'treegrid-arbitration/right/expands-collapsed-parent',
      contract: '@webeverything/contracts/data-grid',
      description: 'Right on a collapsed parent row expands it (aria-expanded false→true); the active cell does NOT move.',
      steps: [
        { do: 'seedHierarchy', rows: [{ id: 'a', level: 1, expandable: true, expanded: false, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 0 },
        { do: 'pressKey', key: 'ArrowRight' },
      ],
      expect: { finalState: 'parent-expanded', aria: { 'aria-expanded': 'true' }, activeCell: { row: 'a', col: 0 } },
      observeVia: ['aria', 'activeCell'],
    },
    {
      id: 'treegrid-arbitration/right/expanded-parent-falls-back-to-cell-move',
      contract: '@webeverything/contracts/data-grid',
      description: 'Right on an already-expanded parent moves to the next cell (cell-movement fallback); aria-expanded unchanged.',
      steps: [
        { do: 'seedHierarchy', rows: [{ id: 'a', level: 1, expandable: true, expanded: true, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 0 },
        { do: 'pressKey', key: 'ArrowRight' },
      ],
      expect: { finalState: 'cell-moved', aria: { 'aria-expanded': 'true' }, activeCell: { row: 'a', col: 1 } },
      observeVia: ['aria', 'activeCell'],
    },
    {
      id: 'treegrid-arbitration/left/collapses-expanded-parent',
      contract: '@webeverything/contracts/data-grid',
      description: 'Left on an expanded parent collapses it (aria-expanded true→false); the active cell does NOT move.',
      steps: [
        { do: 'seedHierarchy', rows: [{ id: 'a', level: 1, expandable: true, expanded: true, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 0 },
        { do: 'pressKey', key: 'ArrowLeft' },
      ],
      expect: { finalState: 'parent-collapsed', aria: { 'aria-expanded': 'false' }, activeCell: { row: 'a', col: 0 } },
      observeVia: ['aria', 'activeCell'],
    },
    {
      id: 'treegrid-arbitration/left/leaf-falls-back-to-cell-move',
      contract: '@webeverything/contracts/data-grid',
      description: 'Left on a leaf row (not at the row start) moves to the previous cell (cell-movement fallback).',
      steps: [
        { do: 'seedHierarchy', rows: [{ id: 'a1', level: 2, expandable: false }] },
        { do: 'focusCell', row: 'a1', col: 1 },
        { do: 'pressKey', key: 'ArrowLeft' },
      ],
      expect: { finalState: 'cell-moved', activeCell: { row: 'a1', col: 0 } },
      observeVia: ['activeCell'],
    },
    {
      id: 'treegrid-arbitration/right/other-column-moves-on-collapsed-parent',
      contract: '@webeverything/contracts/data-grid',
      description: 'Right outside the hierarchy column moves to the next cell, although the row is a collapsed parent; aria-expanded unchanged.',
      steps: [
        { do: 'seedHierarchy', cols: 3, rows: [{ id: 'a', level: 1, expandable: true, expanded: false, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 1 },
        { do: 'pressKey', key: 'ArrowRight' },
      ],
      expect: { finalState: 'cell-moved', aria: { 'aria-expanded': 'false' }, activeCell: { row: 'a', col: 2 } },
      observeVia: ['aria', 'activeCell'],
    },
    {
      id: 'treegrid-arbitration/left/other-column-moves-on-expanded-parent',
      contract: '@webeverything/contracts/data-grid',
      description: 'Left outside the hierarchy column moves to the previous cell, although the row is an expanded parent; aria-expanded unchanged.',
      steps: [
        { do: 'seedHierarchy', cols: 3, rows: [{ id: 'a', level: 1, expandable: true, expanded: true, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 2 },
        { do: 'pressKey', key: 'ArrowLeft' },
      ],
      expect: { finalState: 'cell-moved', aria: { 'aria-expanded': 'true' }, activeCell: { row: 'a', col: 1 } },
      observeVia: ['aria', 'activeCell'],
    },
    {
      id: 'treegrid-arbitration/right/before-hierarchy-column-moves',
      contract: '@webeverything/contracts/data-grid',
      description: 'Right in a column before the hierarchy column (for example checkboxes) moves to the next cell; the collapsed parent stays collapsed.',
      steps: [
        { do: 'seedHierarchy', cols: 3, hierarchyCol: 1, rows: [{ id: 'a', level: 1, expandable: true, expanded: false, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 0 },
        { do: 'pressKey', key: 'ArrowRight' },
      ],
      expect: { finalState: 'cell-moved', aria: { 'aria-expanded': 'false' }, activeCell: { row: 'a', col: 1 } },
      observeVia: ['aria', 'activeCell'],
    },
    {
      id: 'treegrid-arbitration/left/collapses-from-later-hierarchy-column',
      contract: '@webeverything/contracts/data-grid',
      description: 'Left in a hierarchy column that is not the first one collapses the expanded parent; the active cell does NOT move.',
      steps: [
        { do: 'seedHierarchy', cols: 3, hierarchyCol: 1, rows: [{ id: 'a', level: 1, expandable: true, expanded: true, children: ['a1'] }] },
        { do: 'focusCell', row: 'a', col: 1 },
        { do: 'pressKey', key: 'ArrowLeft' },
      ],
      expect: { finalState: 'parent-collapsed', aria: { 'aria-expanded': 'false' }, activeCell: { row: 'a', col: 1 } },
      observeVia: ['aria', 'activeCell'],
    },
  ],
};
