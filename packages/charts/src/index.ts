export {
  CHART_NAMES,
  checkChart,
  describeChart,
  drawChart,
  newChart,
  SAMPLE,
  SERIES_COLORS,
  shapesOf,
  sourceLine,
} from "./chart.ts";
export type { Resolve } from "./context.ts";
export type { Lettering } from "./sketch.ts";
export { type Fit, suggestChart } from "./suggest.ts";
export { type Cells, csvOf, type ReadTable, readCsv, readNumber, tableOf } from "./table.ts";
export { isBar, isRound, isStacked } from "./values.ts";
