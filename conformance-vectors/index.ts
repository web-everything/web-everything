/**
 * Behavioral conformance vectors (#1016) — the WE-owned substrate for the #899 conformance KIT. Ships the
 * vector **schema** + dependency-free structural **validator**, and the per-standard vector **suites**.
 * The runtime driver that executes a suite against a candidate component lives in plateau/FUI per #899
 * (#817 split · #091 hosted→plateau); WE owns only the build-agnostic contract — the vectors and the shape.
 *
 * Pattern: each implemented standard ships a `<standard>.vectors.ts` exporting a `ConformanceVectorSuite`
 * that passes `assertConformanceSuite`. `validator-resolution` is the pattern-establishing exemplar; the
 * remaining standards are the #1042 L3-completion backfill.
 */
export * from './schema.js';
export { microtasksRun } from './microtasks.js';
export { validatorResolutionSuite } from './validator-resolution.vectors.js';
export { sessionReplayEnvelopeSuite } from './session-replay-envelope.vectors.js';
export { notificationSuite } from './notification.vectors.js';
export { slideTransitionReducedMotionSuite } from './slide-transition-reduced-motion.vectors.js';
export { presentationA11ySuite } from './presentation-a11y.vectors.js';
export { navListA11ySuite } from './nav-list-a11y.vectors.js';
export { sectionedNavSuite } from './sectioned-nav.vectors.js';
export { inputFamilySuite } from './input-family.vectors.js';
export { radioGroupSuite } from './radio-group.vectors.js';
export { textNodeSuite } from './text-node.vectors.js';
export { treegridArbitrationSuite } from './treegrid-arbitration.vectors.js';
export { webpolicySuite } from './webpolicy.vectors.js';
export { webprocessSuite } from './webprocess.vectors.js';
export { webcomplianceSuite } from './webcompliance.vectors.js';
export { intlSuite } from './intl.vectors.js';
export { codeViewSuite } from './code-view.vectors.js';
export { dialogSuite } from './dialog.vectors.js';
export { drawerSuite } from './drawer.vectors.js';
export { popoverSuite } from './popover.vectors.js';
export { pressAreaSuite } from './press-area.vectors.js';
export { analyticsSuite } from './analytics.vectors.js';
export { appShellSuite } from './app-shell.vectors.js';
export { reliabilitySuite } from './reliability.vectors.js';
export { webthemeSuite } from './webtheme.vectors.js';
export { timeTrackSuite } from './time-track.vectors.js';
export { relativeTimeSuite } from './relative-time.vectors.js';
export { badgeSuite } from './badge.vectors.js';
export { buttonSuite } from './button.vectors.js';
export { copyButtonSuite } from './copy-button.vectors.js';
export { cardSuite } from './card.vectors.js';
export { colorKeySuite } from './color-key.vectors.js';
export { dataStateSuite } from './data-state.vectors.js';
export { emptyStateSuite } from './empty-state.vectors.js';
export { paginationSuite } from './pagination.vectors.js';
export { progressSuite } from './progress.vectors.js';
export { meterSuite } from './meter.vectors.js';
export { disclosureSuite } from './disclosure.vectors.js';
export { tooltipSuite } from './tooltip.vectors.js';
export { checkboxSuite } from './checkbox.vectors.js';
export { fileFieldSuite } from './file-field.vectors.js';
export { segmentedControlSuite } from './segmented-control.vectors.js';
export { autocompleteSuite } from './autocomplete.vectors.js';
export { menuSuite } from './menu.vectors.js';
export { viewSwitcherSuite } from './view-switcher.vectors.js';
export { breadcrumbSuite } from './breadcrumb.vectors.js';
export { stepperSuite } from './stepper.vectors.js';
export { detailPanelSuite, judgeDetailPanel } from './detail-panel.vectors.js';
export { queryRefreshSuite } from './query-refresh.vectors.js';
export { judgePicturePair } from './picture-pair.vectors.js';
export { recordHeatSuite } from './record-heat.vectors.js';
export { recordLanesSuite } from './record-lanes.vectors.js';
export { recordSeriesSuite } from './record-series.vectors.js';
export { recordChartSuite } from './record-chart.vectors.js';
export { recordRangeSuite } from './record-range.vectors.js';
export { recordPlanSuite } from './record-plan.vectors.js';
export { recordListSuite } from './record-list.vectors.js';
export { recordStorySuite } from './record-story.vectors.js';
export { recordTableSuite } from './record-table.vectors.js';
export { recordStripSuite } from './record-strip.vectors.js';
export { recordTreemapSuite } from './record-treemap.vectors.js';
export { recordTrendSuite } from './record-trend.vectors.js';
export { picturePairSuite } from './picture-pair.vectors.js';
export { liveRegionStatusSuite } from './live-region-status.vectors.js';
export { oneValueSuite } from './one-value.vectors.js';
export { statusLineSuite } from './status-line.vectors.js';
export { tabsSuite } from './tabs.vectors.js';
export { contextsSuite } from './contexts.vectors.js';
export { behavioursSuite } from './behaviours.vectors.js';
export { arrangeSuite } from './arrange.vectors.js';
// The Doc Spec suite (#1163) is a pure (manifest, cases) → DocsSite golden-vector suite, a different shape
// from the interaction-script ConformanceVectorSuite — exported on its own, not in `conformanceSuites`.
export { webdocsDocSpecSuite, assertDocSpecSuite, DocSpecSchemaError } from './webdocs.vectors.js';
// The Web Directives SSR wire-format suite (#2063/#2030) is a pure (directive tree + data) → exact HTML bytes
// golden-vector suite — like webdocs, a different shape from the interaction-script ConformanceVectorSuite, so
// exported on its own, not in `conformanceSuites`. It pins the language-agnostic SSR wire format every renderer
// conforms to (the FUI Node reference renderer #2064 is the oracle). Its language-neutral JSON export
// (`webdirectives-ssr.vectors.json`) + cross-language grading harness contract
// (`webdirectives-ssr-harness-contract.md`) are #2354 — what every non-JS renderer (#2069) is graded against.
export {
  webdirectivesSsrSuite,
  assertSsrWireSuite,
  SsrWireSchemaError,
  djb2KeyHash,
} from './webdirectives-ssr.vectors.js';
export type { SsrWireVector, SsrRefusalVector, SsrWireVectorSuite } from './webdirectives-ssr.vectors.js';

import type { ConformanceVectorSuite } from './schema.js';
import { validatorResolutionSuite } from './validator-resolution.vectors.js';
import { sessionReplayEnvelopeSuite } from './session-replay-envelope.vectors.js';
import { notificationSuite } from './notification.vectors.js';
import { slideTransitionReducedMotionSuite } from './slide-transition-reduced-motion.vectors.js';
import { presentationA11ySuite } from './presentation-a11y.vectors.js';
import { navListA11ySuite } from './nav-list-a11y.vectors.js';
import { sectionedNavSuite } from './sectioned-nav.vectors.js';
import { inputFamilySuite } from './input-family.vectors.js';
import { radioGroupSuite } from './radio-group.vectors.js';
import { textNodeSuite } from './text-node.vectors.js';
import { treegridArbitrationSuite } from './treegrid-arbitration.vectors.js';
import { webpolicySuite } from './webpolicy.vectors.js';
import { webprocessSuite } from './webprocess.vectors.js';
import { webcomplianceSuite } from './webcompliance.vectors.js';
import { intlSuite } from './intl.vectors.js';
import { codeViewSuite } from './code-view.vectors.js';
import { dialogSuite } from './dialog.vectors.js';
import { drawerSuite } from './drawer.vectors.js';
import { popoverSuite } from './popover.vectors.js';
import { pressAreaSuite } from './press-area.vectors.js';
import { analyticsSuite } from './analytics.vectors.js';
import { appShellSuite } from './app-shell.vectors.js';
import { reliabilitySuite } from './reliability.vectors.js';
import { webthemeSuite } from './webtheme.vectors.js';
import { timeTrackSuite } from './time-track.vectors.js';
import { relativeTimeSuite } from './relative-time.vectors.js';
import { badgeSuite } from './badge.vectors.js';
import { buttonSuite } from './button.vectors.js';
import { copyButtonSuite } from './copy-button.vectors.js';
import { cardSuite } from './card.vectors.js';
import { colorKeySuite } from './color-key.vectors.js';
import { dataStateSuite } from './data-state.vectors.js';
import { emptyStateSuite } from './empty-state.vectors.js';
import { paginationSuite } from './pagination.vectors.js';
import { progressSuite } from './progress.vectors.js';
import { meterSuite } from './meter.vectors.js';
import { disclosureSuite } from './disclosure.vectors.js';
import { tooltipSuite } from './tooltip.vectors.js';
import { checkboxSuite } from './checkbox.vectors.js';
import { fileFieldSuite } from './file-field.vectors.js';
import { segmentedControlSuite } from './segmented-control.vectors.js';
import { autocompleteSuite } from './autocomplete.vectors.js';
import { menuSuite } from './menu.vectors.js';
import { viewSwitcherSuite } from './view-switcher.vectors.js';
import { breadcrumbSuite } from './breadcrumb.vectors.js';
import { stepperSuite } from './stepper.vectors.js';
import { detailPanelSuite } from './detail-panel.vectors.js';
import { queryRefreshSuite } from './query-refresh.vectors.js';
import { recordHeatSuite } from './record-heat.vectors.js';
import { recordLanesSuite } from './record-lanes.vectors.js';
import { recordSeriesSuite } from './record-series.vectors.js';
import { recordChartSuite } from './record-chart.vectors.js';
import { recordRangeSuite } from './record-range.vectors.js';
import { recordPlanSuite } from './record-plan.vectors.js';
import { recordListSuite } from './record-list.vectors.js';
import { recordStorySuite } from './record-story.vectors.js';
import { recordTableSuite } from './record-table.vectors.js';
import { recordStripSuite } from './record-strip.vectors.js';
import { recordTreemapSuite } from './record-treemap.vectors.js';
import { recordTrendSuite } from './record-trend.vectors.js';
import { picturePairSuite } from './picture-pair.vectors.js';
import { liveRegionStatusSuite } from './live-region-status.vectors.js';
import { oneValueSuite } from './one-value.vectors.js';
import { statusLineSuite } from './status-line.vectors.js';
import { contextsSuite } from './contexts.vectors.js';
import { behavioursSuite } from './behaviours.vectors.js';
import { arrangeSuite } from './arrange.vectors.js';
import { tabsSuite } from './tabs.vectors.js';

/** The registry of shipped per-standard suites — what the #899 driver enumerates. */
export const conformanceSuites: ReadonlyArray<ConformanceVectorSuite> = [
  validatorResolutionSuite,
  sessionReplayEnvelopeSuite,
  notificationSuite,
  slideTransitionReducedMotionSuite,
  presentationA11ySuite,
  navListA11ySuite,
  sectionedNavSuite,
  inputFamilySuite,
  radioGroupSuite,
  textNodeSuite,
  treegridArbitrationSuite,
  webpolicySuite,
  webprocessSuite,
  webcomplianceSuite,
  intlSuite,
  codeViewSuite,
  dialogSuite,
  drawerSuite,
  popoverSuite,
  pressAreaSuite,
  analyticsSuite,
  appShellSuite,
  reliabilitySuite,
  webthemeSuite,
  timeTrackSuite,
  relativeTimeSuite,
  badgeSuite,
  buttonSuite,
  copyButtonSuite,
  cardSuite,
  colorKeySuite,
  dataStateSuite,
  emptyStateSuite,
  paginationSuite,
  progressSuite,
  meterSuite,
  disclosureSuite,
  tooltipSuite,
  checkboxSuite,
  fileFieldSuite,
  segmentedControlSuite,
  autocompleteSuite,
  menuSuite,
  viewSwitcherSuite,
  breadcrumbSuite,
  stepperSuite,
  detailPanelSuite,
  queryRefreshSuite,
  recordHeatSuite,
  recordLanesSuite,
  recordSeriesSuite,
  recordChartSuite,
  recordRangeSuite,
  recordPlanSuite,
  recordListSuite,
  recordStorySuite,
  recordTableSuite,
  recordStripSuite,
  recordTreemapSuite,
  recordTrendSuite,
  picturePairSuite,
  liveRegionStatusSuite,
  oneValueSuite,
  statusLineSuite,
  contextsSuite,
  behavioursSuite,
  arrangeSuite,
  tabsSuite,
];
