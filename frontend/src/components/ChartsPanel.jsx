import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, Legend, LabelList,
  ReferenceLine, ScatterChart, Scatter, ZAxis, LineChart, Line, AreaChart, Area, ComposedChart,
} from "recharts";
import { Panel } from "@/components/Primitives";
import PillSwitch from "@/components/PillSwitch";
import ChartExplainButton from "@/components/ChartExplainButton";
import { CHART, TipBox, OrderedLegend, legendItemsInSeriesOrder, tooltipItemsInSeriesOrder, formatTipNumber } from "@/lib/chartTheme";
import { resolveChartExplain } from "@/lib/chartExplain";
import { buildCyberPanelChartExplain } from "@/lib/cyberExplain";
import { buildConvictionPanelChartExplain } from "@/lib/convictionExplain";
import { buildTimelinessPanelChartExplain } from "@/lib/timelinessExplain";
import { buildE112PanelChartExplain } from "@/lib/emergency112Explain";
import { buildHspPanelChartExplain } from "@/lib/hspExplain";
import { buildTrainingPanelChartExplain } from "@/lib/trainingExplain";
import {
  RANGE_CATEGORY_LEGEND,
  aggregateAndScoreRanges,
  scoreStatewideOnRangeScale,
} from "@/lib/rangeScore";
import { useApi } from "@/lib/api";
import { MAP_LEGEND, legendCategoryLabel, mapCategoryColor, fmt, fmtDuration, toProperCase } from "@/lib/format";
import { displayRange } from "@/lib/rangeUnitFilters";
import { shortPeriod } from "@/lib/periodFilters";
import { PCT_Y_DOMAIN_DYNAMIC, steppedPctYDomain } from "@/lib/pctYDomain";
import { useIsNarrow } from "@/hooks/useMediaQuery";
import { categoryAxisProps } from "@/lib/chartAxis";

/** Statewide Maharashtra score reference on final-score range charts. */
const MH_SCORE_LINE = { stroke: "#E07B12", dash: "6 4" };

/** "Training · Apr 2026 → Oct 2026" → "Apr–Oct 2026" for vs-target titles. */
function trainingVsTargetPeriodLabel(filterLabel) {
  const raw = String(filterLabel || "");
  const m = raw.match(/([A-Za-z]{3})\s+(20\d{2})\s*→\s*([A-Za-z]{3})\s+(20\d{2})/);
  if (m) {
    const [, bm, by, lm, ly] = m;
    if (by === ly) return `${bm}–${lm} ${ly}`;
    return `${bm} ${by} → ${lm} ${ly}`;
  }
  const single = raw.match(/([A-Za-z]{3}\s+20\d{2})\s*$/);
  if (single) return shortPeriod(single[1]) || single[1];
  return "";
}

const UNIT_SORT_OPTS = [
  { id: "rank", label: "Ranking" },
  { id: "alpha", label: "A to Z" },
];

/** HSP Category Distribution by rank — same bands/labels as Conviction. */
const HSP_CATEGORY_BANDS = [
  { maxRank: 10, label: "Top Performer" },
  { maxRank: 20, label: "Good Performer" },
  { maxRank: 30, label: "Moderate Performer" },
  { maxRank: 40, label: "Needs Improvement" },
];
const HSP_CATEGORY_DEFAULT = "Low Performer";
const HSP_CATEGORY_LEGEND = MAP_LEGEND;

function categoryFromRank(rank, bands = HSP_CATEGORY_BANDS, defaultLabel = HSP_CATEGORY_DEFAULT) {
  if (rank == null || !Number.isFinite(Number(rank))) return defaultLabel;
  const n = Number(rank);
  for (const band of bands) {
    if (n <= band.maxRank) return band.label;
  }
  return defaultLabel;
}

/** Assign Category Distribution from metric ranking (e.g. Fatalities/100, lower better). */
function withMetricRankCategories(rows, key, { ascending = true } = {}) {
  const ranked = [...(rows || [])].sort((a, b) => {
    const av = a?.[key];
    const bv = b?.[key];
    if (av == null && bv == null) return String(a?.unit || "").localeCompare(String(b?.unit || ""));
    if (av == null) return 1;
    if (bv == null) return -1;
    return (ascending ? 1 : -1) * (Number(av) - Number(bv))
      || String(a?.unit || "").localeCompare(String(b?.unit || ""));
  });
  const rankByUnit = new Map();
  ranked.forEach((row, idx) => {
    rankByUnit.set(row.unit, idx + 1);
  });
  return (rows || []).map((row) => {
    const metricRank = rankByUnit.get(row.unit);
    return {
      ...row,
      _metric_rank: metricRank,
      category: categoryFromRank(metricRank),
    };
  });
}

/** 112 response-component stack (matches Overview CO / DO / MDT). */
const COMP_STACK_COLORS = ["#0F3D5E", "#5B7C99", "#1A6B6B"];

const COMMON = (d, { workloadAsBar = false, omitWorkload = false, omitMovement = false } = {}) => [
  ...(omitMovement
    ? []
    : [{
      id: "movement",
      label: "Rank Movement",
      title: `${d} Rank Movement Vs Previous Window`,
      unit: "places (+ = moved up)",
      keys: [["rank_movement", "Rank Movement"]],
      signed: true,
      forceRange: true, // always by range; ignores Range | Unit switch
    }]),
  omitWorkload
    ? {
      id: "volatility",
      label: "Consistency",
      title: `${d} Rate Volatility Across All Periods`,
      unit: "std. deviation in pp (lower = steadier)",
      keys: [["volatility", "Volatility (pp)"]],
      forceGeometry: "line",
      sortAlpha: true,
    }
    : {
      id: "volatility_workload",
      label: "Consistency / Workload",
      tabs: [
        {
          id: "volatility",
          label: "Consistency",
          title: `${d} Rate Volatility Across All Periods`,
          unit: "std. deviation in pp (lower = steadier)",
          keys: [["volatility", "Volatility (pp)"]],
          forceGeometry: "line",
          sortAlpha: true,
        },
        workloadAsBar
          ? {
            id: "workload",
            label: "Workload Share",
            title: `${d} Workload Share Vs Latest Rate`,
            unit: "%",
            keys: [
              ["workload_share", "Workload Share %"],
              ["latest_rate", "Latest Rate %"],
            ],
            forceGeometry: "bar",
            sortAlpha: true,
          }
          : {
            id: "workload",
            label: "Workload Share",
            title: `${d} Workload Share Vs Latest Rate`,
            unit: "4-quadrant · medians as axes",
            keys: [["workload_share", "Workload Share %"]],
            quadrant: true,
            xKey: "workload_share",
            xLabel: "Workload Share %",
            yKey: "latest_rate",
            yLabel: "Latest Rate %",
          },
      ],
    },
];

const CHARTS = {
  conviction: [
    {
      id: "improvement_rates",
      label: "Improvement / Rates",
      // Base vs Latest unit/range rates chart — only meaningful with a comparison window.
      compareOnly: true,
      tabs: [
        {
          id: "rates",
          label: "Base Vs Latest",
          title: "Conviction rate by range: base vs latest",
          titleByScope: (scope) => `Conviction rate by ${scope}: base vs latest`,
          unit: "%",
          keys: [["base_rate", "Base Rate %"], ["latest_rate", "Latest Rate %"]],
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "conviction_rate",
          compareOnly: true,
        },
        {
          id: "improvement",
          label: "Improvement",
          title: "Conviction Improvement",
          unit: "pp",
          keys: [["improvement", "Improvement (pp)"]],
          signed: true,
          mhRef: "change",
          compareOnly: true,
        },
      ],
    },
    {
      id: "score_rank",
      label: "Overall Rank",
      wide: true,
      tabs: [
        {
          id: "score",
          label: "Score",
          title: "Conviction Overall Rank",
          unit: "rank (1 = best) · score 0–100",
          keys: [["rank", "Overall Rank"]],
          areaKey: ["overall_score", "Overall Score"],
          hideArea: true,
          tooltipExtras: [["overall_score", "Overall Score"]],
          rank: true,
          sortAlpha: true,
          forceGeometry: "barArea",
          barFromBottom: true,
          mhRef: "score",
        },
        {
          id: "rate",
          label: "Rate",
          title: "Conviction Rate Ranking",
          unit: "% · sorted high → low",
          keys: [["latest_rate", "Conviction Rate %"]],
          forceGeometry: "bar",
          sortDesc: true,
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "conviction_rate",
          tooltipExtras: [["overall_score", "Overall Score"], ["category", "Category"]],
        },
        {
          id: "change",
          label: "Change",
          title: "Conviction Rate Change",
          unit: "pp · sorted high → low",
          keys: [["improvement", "Change (pp)"]],
          forceGeometry: "bar",
          sortDesc: true,
          signed: true,
          mhRef: "change",
          compareOnly: true,
          tooltipExtras: [["latest_rate", "Conviction Rate %"], ["overall_score", "Overall Score"]],
        },
      ],
    },
  ],
  timeliness: [
    {
      id: "filing_status",
      label: "Filing Status / Improvement",
      wide: true,
      tabs: [
        {
          id: "intime",
          label: "Within-Time %",
          title: "Within-Time % by range: base vs latest",
          titleByScope: (scope) => `Within-Time % by ${scope}: base vs latest`,
          unit: "%",
          keys: [["base_rate", "Base"], ["latest_rate", "Latest"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_rate",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "within_time_rate",
          compareOnly: true,
        },
        {
          id: "beyond",
          label: "Beyond time %",
          title: "Beyond-time % by range: base vs latest",
          titleByScope: (scope) => `Beyond-time % by ${scope}: base vs latest`,
          unit: "% · lower is better",
          keys: [["base_beyond_rate", "Base"], ["latest_beyond_rate", "Latest"]],
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_beyond_rate",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "beyond",
          compareOnly: true,
        },
        {
          id: "mix",
          label: "Status mix",
          title: "Filing status mix by range",
          titleByScope: (scope) => `Filing status mix by ${scope}`,
          unit: "% of registered · latest",
          keys: [
            ["latest_rate", "Within-Time"],
            ["latest_beyond_rate", "Beyond time"],
            ["latest_pending_rate", "Pending"],
          ],
          keyColors: ["#1d6f6a", "#b3261e", "#b9c3ce"],
          stack: true,
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_rate",
          yDomain: [0, 100],
        },
        {
          id: "improvement",
          label: "Improvement",
          title: "Within-Time Improvement",
          titleByScope: (scope) => `Within-Time Improvement by ${scope}`,
          unit: "pp",
          keys: [["improvement", "Improvement (pp)"]],
          forceGeometry: "bar",
          signed: true,
          sortDesc: true,
          sortKey: "improvement",
          mhRef: "change",
          compareOnly: true,
        },
      ],
    },
    {
      id: "every_unit_ranked",
      label: "Every unit, ranked",
      wide: true,
      tabs: [
        {
          id: "score",
          label: "Score",
          title: "Charge Sheet Overall Score Ranking",
          unit: "0–100 · high → low · colour = category",
          keys: [["overall_score", "Overall Score"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "overall_score",
          colorByCategory: true,
          yDomain: [0, 100],
          mhRef: "score",
          tooltipExtras: [["latest_rate", "Within-Time %"], ["rank", "Rank"], ["category", "Category"]],
        },
        {
          id: "intime",
          label: "Within-Time %",
          title: "Within-Time Rate Ranking",
          unit: "% · high → low · colour = category",
          keys: [["latest_rate", "Within-Time %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_rate",
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "within_time_rate",
          tooltipExtras: [["overall_score", "Overall Score"], ["rank", "Rank"], ["category", "Category"]],
        },
        {
          id: "beyond",
          label: "Beyond time %",
          title: "Beyond-Time Rate Ranking",
          unit: "% · lower is better · colour = category",
          keys: [["latest_beyond_rate", "Beyond time %"]],
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_beyond_rate",
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "beyond",
          tooltipExtras: [["overall_score", "Overall Score"], ["rank", "Rank"], ["category", "Category"]],
        },
        {
          id: "change",
          label: "Change",
          title: "Within-Time Rate Change",
          unit: "pp · high → low",
          keys: [["improvement", "Change (pp)"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "improvement",
          signed: true,
          mhRef: "change",
          compareOnly: true,
          tooltipExtras: [["latest_rate", "Within-Time %"], ["overall_score", "Overall Score"], ["rank", "Rank"]],
        },
        {
          id: "pending",
          label: "Pending",
          title: "Charge Sheets Still Pending (Base Vs Latest)",
          unit: "% of registered (lower is better)",
          keys: [["base_pending_rate", "Base Pending %"], ["latest_pending_rate", "Latest Pending %"]],
          sortAlpha: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          compareOnly: true,
        },
      ],
    },
  ],
  emergency112: [
    {
      id: "improvement_tabs",
      label: "Response / ≤100m / Components",
      wide: true,
      tabs: [
        {
          id: "response_time",
          label: "Response time",
          title: "Avg response time by range: base vs latest",
          titleByScope: (scope) => `Avg response time by ${scope}: base vs latest`,
          unit: "mm:ss · lower is better · best first",
          keys: [
            ["base_total_sec", "Base"],
            ["latest_total_sec", "Latest"],
          ],
          durationAxis: true,
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_total_sec",
          mhRef: "time",
          tooltipExtras: [["time_improvement_pct", "Time improvement %", "%"]],
          compareOnly: true,
        },
        {
          id: "closed_100m",
          label: "≤100m %",
          title: "Calls Closed Within 100 Meters",
          unit: "events",
          keys: [
            ["base_num", "Base ≤100m"],
            ["latest_num", "Latest ≤100m"],
          ],
          sortAlpha: true,
          tooltipExtras: [
            ["base_rate", "Base ≤100m %", "%"],
            ["latest_rate", "Latest ≤100m %", "%"],
          ],
          compareOnly: true,
        },
        {
          id: "components",
          label: "Time components",
          title: "Response time components",
          titleByScope: (scope) => `Response time components by ${scope}`,
          unit: "mm:ss · avg per responded call · fastest first",
          keys: [
            ["latest_co_sec", "CO (call handling)"],
            ["latest_do_sec", "DO (dispatch)"],
            ["latest_mdt_sec", "MDT (travel to scene)"],
          ],
          keyColors: COMP_STACK_COLORS,
          stack: true,
          stackLabels: true,
          durationAxis: true,
          forceGeometry: "bar",
          sortTotalAsc: true,
        },
      ],
    },
    {
      id: "every_unit_ranked",
      label: "Every unit, ranked",
      wide: true,
      tabs: [
        {
          id: "score",
          label: "Score",
          title: "112 Overall Score Ranking",
          unit: "overall score (0–100) · high → low · colour = category",
          keys: [["overall_score", "Overall Score"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "overall_score",
          colorByCategory: true,
          yDomain: [0, 100],
          mhRef: "score",
          tooltipExtras: [
            ["latest_rate", "≤100m %", "%"],
            ["time_improvement_pct", "Time improvement %", "%"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "response_time",
          label: "Response time",
          title: "112 Response Time Ranking",
          unit: "mm:ss · lower is better · colour = category",
          keys: [["latest_total_sec", "Response time"]],
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_total_sec",
          colorByCategory: true,
          durationAxis: true,
          mhRef: "time",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["time_improvement_pct", "Time improvement %", "%"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "closure",
          label: "≤100m %",
          title: "112 ≤100m Rate Ranking",
          unit: "% · high → low · colour = category",
          keys: [["latest_rate", "≤100m %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_rate",
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "rate",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["latest_num", "Latest ≤100m events"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "time_imp",
          label: "Time improvement",
          title: "112 Time Improvement Ranking",
          unit: "% faster vs base · high → low",
          keys: [["time_improvement_pct", "Time improvement %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "time_improvement_pct",
          signed: true,
          mhRef: "time_imp",
          compareOnly: true,
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
      ],
    },
  ],
  training: [
    {
      id: "headcount_trained_rates",
      label: "Headcount / Trained / %",
      wide: true,
      tabs: [
        {
          id: "rates",
          label: "% Trained",
          title: "Training % Trained vs Target",
          titleByScope: (scope, { filterLabel } = {}) => {
            const period = trainingVsTargetPeriodLabel(filterLabel);
            const base = `Training % Trained vs Target by ${scope === "range" ? "Range" : "Unit"}`;
            return period ? `${base} · ${period}` : base;
          },
          unit: "sorted high → low · higher is better",
          keys: [["base_rate", "Base %"], ["latest_rate", "Latest %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_rate",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "training_rate",
        },
        {
          id: "trained",
          label: "People Trained",
          title: "Base Vs Latest People Trained",
          unit: "people",
          keys: [["base_num", "Base Trained"], ["latest_num", "Latest Trained"]],
        },
        {
          id: "headcount",
          label: "Headcount",
          title: "Base Vs Latest Unit Headcount",
          unit: "people",
          keys: [["base_den", "Base Headcount"], ["latest_den", "Latest Headcount"]],
        },
      ],
    },
  ],
  firing: [
    {
      id: "completion_remaining",
      label: "Completion / Remaining",
      wide: true,
      tabs: [
        {
          id: "completion",
          label: "Completion %",
          title: "Completion %",
          unit: "%",
          keys: [["latest_rate", "Completion %"]],
          sort: true,
          forceGeometry: "bar",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
        },
        {
          id: "remaining",
          label: "Completed / Remaining",
          title: "Completed Firing And Remaining",
          unit: "officers",
          keys: [["latest_num", "Completed"], ["latest_beyond", "Remaining"]],
          forceGeometry: "bar",
        },
      ],
    },
  ],
  antf: [
    { id: "meetings", label: "Meetings", title: "Base Vs Latest Meetings", unit: "meetings", keys: [["base_meetings", "Base Meetings"], ["latest_meetings", "Latest Meetings"]], wide: true },
    { id: "mom", label: "MoM Uploaded", title: "MoM Uploaded On NCORD Portal (Jan–Oct YTD)", unit: "months uploaded", keys: [["mom_uploaded", "MoM Uploaded"]], sort: true },
    { id: "marks", label: "Total Marks", title: "Total Marks Scored", unit: "marks", keys: [["marks", "Total Marks"]], sort: true, wide: true },
    { id: "rank", label: "Rank", title: "ANTF Rank By Total Marks", unit: "rank (1 = best)", keys: [["rank", "Rank"]], rank: true },
    { id: "split", label: "Marks Split", title: "Meeting Marks Vs Minutes-Upload Marks", unit: "marks", keys: [["meeting_marks", "Meeting Marks"], ["upload_marks", "Minutes Marks"]] },
    ...COMMON("ANTF"),
  ],
  hsp: [
    {
      id: "accidents_killed",
      label: "Accidents / Fatalities",
      // Base vs Latest / reduction charts — only meaningful with a comparison window.
      compareOnly: true,
      tabs: [
        {
          id: "fatality_rate",
          label: "Fatalities / 100 acc.",
          title: "Fatalities per 100 accidents: base vs latest",
          titleByScope: (scope) => `Fatalities per 100 accidents by ${scope}: base vs latest`,
          unit: "lower is better · best first",
          keys: [["base_rate", "Base"], ["latest_rate", "Latest"]],
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_rate",
          mhRef: "fatality_rate",
          compareOnly: true,
        },
        {
          id: "killed",
          label: "Fatalities",
          title: "Base Vs Latest Total Fatalities",
          unit: "persons (lower is better)",
          keys: [["base_killed", "Base Fatalities"], ["latest_killed", "Latest Fatalities"]],
          forceGeometry: "bar",
          sortAlpha: true,
          compareOnly: true,
        },
        {
          id: "accidents",
          label: "Accidents",
          title: "Base Vs Latest Total Accidents",
          unit: "accidents (lower is better)",
          keys: [["base_accidents", "Base Accidents"], ["latest_accidents", "Latest Accidents"]],
          forceGeometry: "line",
          sortAlpha: true,
          compareOnly: true,
        },
        {
          id: "reduction",
          label: "Reduction vs base",
          title: "Reduction vs base",
          titleByScope: (scope) => `Reduction vs base by ${scope} (%)`,
          unit: "positive = fewer than base",
          tooltipUnit: "%",
          tooltipCountKeys: {
            killed_reduction_pct: { base: ["base_killed", "base_num"], latest: ["latest_killed", "latest_num"] },
            accident_reduction_pct: { base: ["base_accidents", "base_den"], latest: ["latest_accidents", "latest_den"] },
            injured_reduction_pct: { base: ["base_injured"], latest: ["latest_injured"] },
          },
          keys: [
            ["killed_reduction_pct", "Fatalities"],
            ["accident_reduction_pct", "Accidents"],
            ["injured_reduction_pct", "Injured (not scored)"],
          ],
          keyColors: ["#b3261e", "#12385c", "#a9bccf"],
          keepSeriesColors: true,
          forceGeometry: "bar",
          signed: true,
          sortDesc: true,
          sortKey: "killed_reduction_pct",
          compareOnly: true,
        },
      ],
    },
    {
      id: "every_unit_ranked",
      label: "Every unit, ranked",
      wide: true,
      tabs: [
        {
          id: "score",
          label: "Score",
          title: "HSP Overall Score Ranking",
          unit: "overall score (0–100) · high → low · colour = category",
          keys: [["overall_score", "Overall Score"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "overall_score",
          colorByCategory: true,
          categoryLegend: HSP_CATEGORY_LEGEND,
          yDomain: [0, 100],
          mhRef: "score",
          tooltipExtras: [
            ["latest_rate", "Fatalities / 100"],
            ["killed_reduction_pct", "Fatality reduction %", "%"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "fatality_rate",
          label: "Fatalities / 100 acc.",
          title: "HSP Fatalities per 100 Accidents Ranking",
          unit: "fatalities / 100 accidents · lower is better · colour = category",
          keys: [["latest_rate", "Fatalities / 100"]],
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_rate",
          colorByCategory: true,
          categoryLegend: HSP_CATEGORY_LEGEND,
          mhRef: "fatality_rate",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["latest_killed", "Fatalities"],
            ["latest_accidents", "Accidents"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "accidents_ranked",
          label: "Accidents",
          title: "HSP Accidents Ranking",
          unit: "accidents (lower is better) · colour = category",
          keys: [["latest_accidents", "Accidents"]],
          forceGeometry: "bar",
          sortAsc: true,
          sortKey: "latest_accidents",
          colorByCategory: true,
          categoryLegend: HSP_CATEGORY_LEGEND,
          mhRef: "accidents",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["latest_rate", "Fatalities / 100"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "fatality_reduction",
          label: "Fatality reduction",
          title: "HSP Fatality Reduction Ranking",
          unit: "% fewer fatalities vs base · high → low",
          keys: [["killed_reduction_pct", "Fatality reduction %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "killed_reduction_pct",
          signed: true,
          mhRef: "change",
          compareOnly: true,
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["latest_rate", "Fatalities / 100"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
      ],
    },
  ],
  cybercrime: [
    {
      id: "base_vs_latest",
      label: "Score by range",
      wide: true,
      tabs: [
        {
          id: "bvl_score",
          label: "Score",
          title: "Score by range: base vs latest",
          titleByScope: (scope) => `Score by ${scope}: base vs latest`,
          unit: "performance score (40 detection + 40 frozen + 20 recovered) of each period · higher is better",
          keys: [
            ["base_performance_score", "Base score"],
            ["performance_score", "Latest score"],
          ],
          keyColors: ["#a9bccf", "#12385c"],
          keepSeriesColors: true,
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "performance_score",
          yDomain: [0, 100],
          mhRef: "perf",
          compareOnly: true,
          tooltipExtras: [
            ["score_delta", "Δ Score"],
            ["overall_score", "Overall Score"],
          ],
          explain: {
            description: "Performance score for each period (base vs latest), scored 40/40/20 within that period’s cohort.",
            expression: "performance = Detection×40% + Frozen×40% + Recovered×20% (min–max within period)",
            example: "Stronger detection and freeze rates in the latest period raise the dark bar vs the light base bar.",
          },
        },
        {
          id: "bvl_detection",
          label: "Detection",
          title: "Detection (%) by range: base vs latest",
          titleByScope: (scope) => `Detection (%) by ${scope}: base vs latest`,
          unit: "% · higher is better",
          keys: [
            ["base_detection_pct", "Base"],
            ["latest_detection_pct", "Latest"],
          ],
          keyColors: ["#a9bccf", "#12385c"],
          keepSeriesColors: true,
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_detection_pct",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "detection",
          compareOnly: true,
        },
        {
          id: "bvl_frozen",
          label: "Frozen",
          title: "Frozen (%) by range: base vs latest",
          titleByScope: (scope) => `Frozen (%) by ${scope}: base vs latest`,
          unit: "% of fraud amount · higher is better",
          keys: [
            ["base_freeze_pct", "Base"],
            ["latest_freeze_pct", "Latest"],
          ],
          keyColors: ["#a9bccf", "#12385c"],
          keepSeriesColors: true,
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_freeze_pct",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "freeze",
          compareOnly: true,
        },
        {
          id: "bvl_recovered",
          label: "Recovered",
          title: "Recovered (%) by range: base vs latest",
          titleByScope: (scope) => `Recovered (%) by ${scope}: base vs latest`,
          unit: "% of fraud amount · higher is better",
          keys: [
            ["base_recovery_pct", "Base"],
            ["latest_recovery_pct", "Latest"],
          ],
          keyColors: ["#a9bccf", "#12385c"],
          keepSeriesColors: true,
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_recovery_pct",
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "recovery",
          compareOnly: true,
        },
        {
          id: "amounts",
          label: "Amounts (₹ L)",
          title: "Fraud, frozen and recovered amounts by range (₹ Lakh)",
          titleByScope: (scope) => `Fraud, frozen and recovered amounts by ${scope} (₹ Lakh)`,
          unit: "₹ Lakh · latest period · highest fraud first",
          keys: [
            ["latest_fraud_lakh", "Fraud amount (₹ L)"],
            ["latest_freeze_lakh", "Frozen (₹ L)"],
            ["latest_recover_lakh", "Recovered (₹ L)"],
          ],
          keyColors: ["#a9bccf", "#12385c", "#1d6f6a"],
          keepSeriesColors: true,
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_fraud_lakh",
        },
      ],
    },
    {
      id: "every_unit_ranked",
      label: "Every unit, ranked",
      wide: true,
      tabs: [
        {
          id: "score",
          label: "Score",
          title: "Cyber Crime Overall Score Ranking",
          unit: "overall score (0–100, higher is better) · colour = category",
          keys: [["overall_score", "Overall Score"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "overall_score",
          colorByCategory: true,
          yDomain: [0, 100],
          mhRef: "score",
          tooltipExtras: [
            ["latest_detection_pct", "Detection %", "%"],
            ["latest_freeze_pct", "Frozen %", "%"],
            ["latest_recovery_pct", "Recovered %", "%"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "detection",
          label: "Detection",
          title: "Cyber Crime Detection Rate Ranking",
          unit: "detection % · high → low · colour = category",
          keys: [["latest_detection_pct", "Detection %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_detection_pct",
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "detection",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "frozen",
          label: "Frozen",
          title: "Cyber Crime Frozen Rate Ranking",
          unit: "frozen % of fraud amount · high → low · colour = category",
          keys: [["latest_freeze_pct", "Frozen %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_freeze_pct",
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "freeze",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "recovered",
          label: "Recovered",
          title: "Cyber Crime Recovered Rate Ranking",
          unit: "recovered % of fraud amount · high → low · colour = category",
          keys: [["latest_recovery_pct", "Recovered %"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "latest_recovery_pct",
          colorByCategory: true,
          yDomainDynamic: PCT_Y_DOMAIN_DYNAMIC,
          mhRef: "recovery",
          tooltipExtras: [
            ["overall_score", "Overall Score"],
            ["rank", "Rank"],
            ["category", "Category"],
          ],
        },
        {
          id: "score_delta",
          label: "Δ Score",
          title: "Cyber Crime Score Change Ranking",
          unit: "change in performance score vs base (points; latest − base) · high → low",
          keys: [["score_delta", "Δ Score"]],
          forceGeometry: "bar",
          sortDesc: true,
          sortKey: "score_delta",
          signed: true,
          mhRef: "score_delta",
          compareOnly: true,
          tooltipExtras: [
            ["performance_score", "Latest performance"],
            ["base_performance_score", "Base performance"],
            ["overall_score", "Overall Score"],
            ["rank", "Rank"],
          ],
        },
      ],
    },
  ],
};

/** % reduction vs base (positive = fewer events). */
function reductionPct(base, latest) {
  if (base == null || base === 0 || latest == null) return null;
  const b = Number(base);
  const l = Number(latest);
  if (!Number.isFinite(b) || !Number.isFinite(l) || b === 0) return null;
  return (100 * (b - l)) / b;
}

function toLakh(v) {
  if (v == null || !Number.isFinite(Number(v))) return null;
  return Number(v) / 1e5;
}

function withCyberLakh(row) {
  if (!row) return row;
  return {
    ...row,
    latest_fraud_lakh: toLakh(row.latest_fraud_amt),
    latest_freeze_lakh: toLakh(row.latest_freeze_amt),
    latest_recover_lakh: toLakh(row.latest_recover_amt),
  };
}

function withHspReductions(row) {
  if (!row) return row;
  const out = withCyberLakh({ ...row });
  if (out.accident_reduction_pct == null) {
    out.accident_reduction_pct = reductionPct(
      out.base_accidents ?? out.base_den,
      out.latest_accidents ?? out.latest_den,
    );
  }
  if (out.killed_reduction_pct == null) {
    out.killed_reduction_pct = reductionPct(
      out.base_killed ?? out.base_num,
      out.latest_killed ?? out.latest_num,
    );
  }
  if (out.injured_reduction_pct == null) {
    out.injured_reduction_pct = reductionPct(out.base_injured, out.latest_injured);
  }
  return out;
}

function signedFill(value, invert) {
  if (value == null || Number.isNaN(value)) return CHART.navySoft;
  const good = invert ? value <= 0 : value >= 0;
  return good ? CHART.emerald : CHART.rose;
}

const SUM_KEYS = new Set([
  "base_den", "base_num", "latest_den", "latest_num",
  "base_beyond", "latest_beyond", "base_pending", "latest_pending",
  "meetings", "mom_uploaded", "marks", "meeting_marks", "upload_marks",
  "base_accidents", "latest_accidents", "base_killed", "latest_killed", "base_injured", "latest_injured",
  "workload_share",
  "base_registered", "latest_registered", "base_detected", "latest_detected",
  "base_fraud_amt", "latest_fraud_amt", "base_freeze_amt", "latest_freeze_amt",
  "base_recover_amt", "latest_recover_amt",
]);

const AVG_KEYS = new Set([
  "overall_score", "performance_score", "base_performance_score", "score_delta",
  "improvement_score", "improvement_marks",
  "rank", "rank_movement", "volatility", "session_jmfc_gap",
  "time_improvement_pct", "pct_improvement", "beyond_change",
  "accident_perf_score", "killed_perf_score",
  "accident_improvement_marks", "killed_improvement_marks",
  "base_total_sec", "latest_total_sec",
  "base_co_sec", "latest_co_sec", "base_do_sec", "latest_do_sec", "base_mdt_sec", "latest_mdt_sec",
]);

function avg(vals) {
  const nums = vals.filter((v) => v != null && !Number.isNaN(v));
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function rate(num, den) {
  return den ? (100 * num) / den : null;
}

/** Most common scored category among units; ties break toward the lower average score. */
function majorityCategory(units) {
  const scored = (units || []).filter((r) => r.category && r.category !== "Not scored");
  if (!scored.length) return null;
  const counts = {};
  scored.forEach((r) => { counts[r.category] = (counts[r.category] || 0) + 1; });
  const maxCount = Math.max(...Object.values(counts));
  const tied = Object.keys(counts).filter((c) => counts[c] === maxCount);
  if (tied.length === 1) return tied[0];
  let best = tied[0];
  let bestAvg = Infinity;
  tied.forEach((c) => {
    const vals = scored.filter((r) => r.category === c && r.overall_score != null).map((r) => Number(r.overall_score));
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : Infinity;
    if (mean < bestAvg) {
      bestAvg = mean;
      best = c;
    }
  });
  return best;
}

/** Conviction range charts: average unit scores and assign the majority unit category. */
function aggregateByRangeLegacy(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = displayRange(r.range) || "Unassigned";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.entries()].map(([rangeName, units]) => {
    const out = {
      unit: rangeName,
      range: rangeName,
      eligible: true,
      unit_count: units.length,
      _isRange: true,
      category: majorityCategory(units),
    };
    const sum = (k) => units.reduce((s, u) => s + (Number(u[k]) || 0), 0);
    for (const k of SUM_KEYS) out[k] = sum(k);
    for (const k of AVG_KEYS) out[k] = avg(units.map((u) => u[k]));

    out.base_rate = rate(out.base_num, out.base_den);
    out.latest_rate = rate(out.latest_num, out.latest_den);
    if (out.base_rate != null && out.latest_rate != null) {
      out.improvement = out.latest_rate - out.base_rate;
    } else {
      out.improvement = avg(units.map((u) => u.improvement));
    }
    out.base_acquittal_rate = out.base_rate == null ? null : 100 - out.base_rate;
    out.latest_acquittal_rate = out.latest_rate == null ? null : 100 - out.latest_rate;
    out.base_beyond_rate = rate(out.base_beyond, out.base_den);
    out.latest_beyond_rate = rate(out.latest_beyond, out.latest_den);
    out.base_pending_rate = rate(out.base_pending, out.base_den);
    out.latest_pending_rate = rate(out.latest_pending, out.latest_den);
    if (out.base_beyond_rate != null && out.latest_beyond_rate != null) {
      out.beyond_change = out.latest_beyond_rate - out.base_beyond_rate;
    }
    out.accident_reduction_pct = reductionPct(
      out.base_accidents ?? out.base_den,
      out.latest_accidents ?? out.latest_den,
    );
    out.killed_reduction_pct = reductionPct(
      out.base_killed ?? out.base_num,
      out.latest_killed ?? out.latest_num,
    );
    out.injured_reduction_pct = reductionPct(out.base_injured, out.latest_injured);
    out.base_detection_pct = rate(
      out.base_detected ?? out.base_num,
      out.base_registered ?? out.base_den,
    );
    out.latest_detection_pct = rate(
      out.latest_detected ?? out.latest_num,
      out.latest_registered ?? out.latest_den,
    );
    out.base_freeze_pct = rate(out.base_freeze_amt, out.base_fraud_amt);
    out.latest_freeze_pct = rate(out.latest_freeze_amt, out.latest_fraud_amt);
    out.base_recovery_pct = rate(out.base_recover_amt, out.base_fraud_amt);
    out.latest_recovery_pct = rate(out.latest_recover_amt, out.latest_fraud_amt);
    out.latest_fraud_lakh = toLakh(out.latest_fraud_amt);
    out.latest_freeze_lakh = toLakh(out.latest_freeze_amt);
    out.latest_recover_lakh = toLakh(out.latest_recover_amt);
    return out;
  });
}

function usesLegacyRangeAggregation(domain, chartVariant = null) {
  if (domain === "training") return chartVariant === "training";
  // Conviction ranges sum raw unit counts, then recompute scores / ranks / categories.
  return domain === "timeliness" || domain === "emergency112" || domain === "hsp" || domain === "cybercrime";
}

function aggregateByRange(rows, opts = {}) {
  if (usesLegacyRangeAggregation(opts.domain, opts.chartVariant)) return aggregateByRangeLegacy(rows);
  return aggregateAndScoreRanges(rows, {
    ...opts,
    domain: opts.domain || "conviction",
    rangeKey: (r) => displayRange(r.range) || "Unassigned",
  });
}


function labelColumnWidth(rows, narrow = false) {
  const longest = rows.reduce((m, r) => Math.max(m, String(r.unit || "").length), 0);
  const max = narrow ? 120 : 200;
  const min = narrow ? 72 : 96;
  return Math.min(max, Math.max(min, Math.ceil(longest * (narrow ? 5.5 : 6.6))));
}

function chartBodyHeight(count, geometry, narrow = false) {
  if (geometry === "quadrant") return narrow ? 360 : 480;
  if (geometry === "horizontal") return Math.max(narrow ? 280 : 320, count * (narrow ? 16 : 18));
  const axis = categoryAxisProps(count, narrow).height;
  return (narrow ? 200 : 220) + axis;
}

/** Category distribution legend (optional area series for rank/score combo charts). */
function ComboCategoryLegend({
  areaName,
  areaColor,
  hidden,
  onToggle,
  showArea = true,
  items = MAP_LEGEND,
  testId = "chart-combo-legend",
}) {
  return (
    <div
      className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap justify-center gap-x-3 gap-y-1.5 w-full text-[11px] text-slate-600"
      data-testid={testId}
    >
      {(items || MAP_LEGEND).map((item) => {
        const off = hidden.includes(item.label);
        return (
          <button
            key={item.label}
            type="button"
            aria-pressed={!off}
            onClick={() => onToggle(item.label)}
            data-testid={`${testId}-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
            className={`inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 hover:bg-slate-100 ${off ? "opacity-40 line-through" : ""}`}
          >
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0 border border-black/10"
              style={{ background: item.color }}
              aria-hidden
            />
            {item.label}
          </button>
        );
      })}
      {showArea ? (
        <span className="inline-flex items-center gap-1.5" data-testid="chart-score-legend">
          <span
            className="h-2.5 w-2.5 rounded-sm shrink-0"
            style={{ background: areaColor || CHART.amber }}
            aria-hidden
          />
          {areaName || "Overall score"} (area map)
        </span>
      ) : null}
    </div>
  );
}

/** Multi-series legend below the plot (outside the chart SVG). */
function SeriesKeysLegend({ keys, colors }) {
  if (!keys || keys.length < 2) return null;
  return (
    <div
      className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap justify-center gap-x-4 gap-y-1.5 w-full text-[11px] text-slate-600"
      data-testid="chart-series-legend"
    >
      {keys.map(([key, name], i) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-[2px] shrink-0"
            style={{ background: (colors && colors[i]) || CHART.dual[i % CHART.dual.length] }}
            aria-hidden
          />
          {name}
        </span>
      ))}
    </div>
  );
}

function DurationTipBox({ active, payload, label, showTotal = true, extras = [] }) {
  if (!active || !payload?.length) return null;
  const rows = tooltipItemsInSeriesOrder(payload);
  const total = rows.reduce((s, p) => s + (Number(p.value) || 0), 0);
  const row = payload[0]?.payload;
  return (
    <div className="rounded-sm bg-[#0B1220] text-white text-xs px-3 py-2 shadow-lg border border-slate-800">
      <div className="font-semibold mb-1 text-slate-200">{label}</div>
      {rows.map((p) => (
        <div key={p.dataKey} className="font-num flex items-center gap-2">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: p.color || CHART.navy }} />
          <span className="text-slate-400">{p.name}:</span>
          <span className="font-semibold">{fmtDuration(p.value)}</span>
        </div>
      ))}
      {showTotal ? (
        <div className="font-num flex items-center gap-2 mt-1 pt-1 border-t border-slate-700">
          <span className="text-slate-400">Total:</span>
          <span className="font-semibold">{fmtDuration(total)}</span>
        </div>
      ) : null}
      {(extras || []).map((extra) => {
        const [key, name, suffix = ""] = extra || [];
        if (!key) return null;
        const v = row?.[key];
        const display = v == null || v === undefined
          ? "—"
          : (typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)))
            ? formatTipNumber(key, v, suffix)
            : String(v));
        return (
          <div key={key} className="font-num flex items-center gap-2">
            <span className="h-2 w-2 rounded-full shrink-0 bg-slate-500" />
            <span className="text-slate-400">{name}:</span>
            <span className="font-semibold">{display}</span>
          </div>
        );
      })}
    </div>
  );
}

function stackTotalSec(row, keys) {
  return (keys || []).reduce((s, [k]) => s + (Number(row?.[k]) || 0), 0);
}

function niceCeil(value, step = 1) {
  if (!Number.isFinite(value) || value <= 0) return step;
  return Math.ceil(value / step) * step;
}

function mhScoreTick(maharashtraScore) {
  if (maharashtraScore == null || !Number.isFinite(Number(maharashtraScore))) return null;
  return Math.max(0, Math.min(100, Number(maharashtraScore)));
}

function mhRefTick(kind, {
  score, rate, beyond, change, time, timeImp, freeze, recovery, scoreDelta, perf, accidents,
} = {}) {
  if (kind === "score") return mhScoreTick(score);
  if (kind === "perf") return mhScoreTick(perf ?? score);
  if (kind === "rate" || kind === "conviction_rate" || kind === "within_time_rate"
    || kind === "detection" || kind === "fatality_rate" || kind === "training_rate") {
    const n = Number(rate);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "beyond") {
    const n = Number(beyond);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "change") {
    const n = Number(change);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "time") {
    const n = Number(time);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "time_imp") {
    const n = Number(timeImp);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "freeze") {
    const n = Number(freeze);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "recovery") {
    const n = Number(recovery);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "score_delta") {
    const n = Number(scoreDelta);
    return Number.isFinite(n) ? n : null;
  }
  if (kind === "accidents") {
    const n = Number(accidents);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function mhRefLabel(kind) {
  if (kind === "conviction_rate") return "Maharashtra conviction rate";
  if (kind === "within_time_rate") return "Maharashtra Within-Time rate";
  if (kind === "rate") return "Maharashtra ≤100m %";
  if (kind === "fatality_rate") return "Maharashtra fatalities / 100 accidents";
  if (kind === "training_rate") return "Maharashtra % trained";
  if (kind === "accidents") return "Maharashtra avg accidents";
  if (kind === "detection") return "Maharashtra detection %";
  if (kind === "beyond") return "Maharashtra beyond-time %";
  if (kind === "change") return "Maharashtra change";
  if (kind === "time") return "Maharashtra latest";
  if (kind === "time_imp") return "Maharashtra time improvement";
  if (kind === "freeze") return "Maharashtra frozen %";
  if (kind === "recovery") return "Maharashtra recovered %";
  if (kind === "score_delta") return "Maharashtra Δ score";
  if (kind === "perf") return "Maharashtra latest";
  return "Maharashtra score";
}

function mhRefValueText(kind, y) {
  const n = Number(y);
  if (!Number.isFinite(n)) return "—";
  if (kind === "change") return `${n > 0 ? "+" : ""}${fmt(n, 1)} pp`;
  if (kind === "score_delta") return `${n > 0 ? "+" : ""}${fmt(n, 1)}`;
  if (kind === "time_imp") return `${n > 0 ? "+" : ""}${fmt(n, 1)}%`;
  if (kind === "time") return fmtDuration(n);
  if (kind === "fatality_rate") return fmt(n, 1);
  if (kind === "accidents") return fmt(n, 1);
  if (kind === "rate" || kind === "conviction_rate" || kind === "within_time_rate"
    || kind === "beyond" || kind === "detection" || kind === "freeze" || kind === "recovery"
    || kind === "training_rate") {
    return `${fmt(n, 1)}%`;
  }
  return fmt(n, 1);
}

/** Mean unit accidents — comparable Y-scale for HSP Accidents ranking (state total would be off-scale). */
function meanUnitAccidents(rows) {
  const vals = (rows || [])
    .map((r) => Number(r?.latest_accidents))
    .filter((n) => Number.isFinite(n));
  if (!vals.length) return null;
  return vals.reduce((s, n) => s + n, 0) / vals.length;
}

/** Custom Recharts label: parameter above the line; number below. */
function MhLineLabel({ viewBox, valueText, paramText }) {
  if (!viewBox) return null;
  const x = (viewBox.x || 0) + (viewBox.width || 0) - 4;
  const y = viewBox.y || 0;
  return (
    <g data-testid="chart-mh-line-label">
      <text
        x={x}
        y={y - 5}
        textAnchor="end"
        fill={MH_SCORE_LINE.stroke}
        fontSize={11}
        fontWeight={700}
      >
        {paramText}
      </text>
      <text
        x={x}
        y={y + 13}
        textAnchor="end"
        fill={MH_SCORE_LINE.stroke}
        fontSize={10}
        fontWeight={600}
      >
        {valueText}
      </text>
    </g>
  );
}

function MhReferenceLine({ y, yAxisId, kind = "score" }) {
  if (y == null || !Number.isFinite(Number(y))) return null;
  const valueText = mhRefValueText(kind, y);
  const paramText = mhRefLabel(kind);
  return (
    <ReferenceLine
      yAxisId={yAxisId}
      y={Number(y)}
      stroke={MH_SCORE_LINE.stroke}
      strokeWidth={2}
      strokeDasharray={MH_SCORE_LINE.dash}
      ifOverflow="extendDomain"
      label={<MhLineLabel valueText={valueText} paramText={paramText} />}
    />
  );
}

/** Fixed or data-driven Y domain for % charts (stepped 25→40→60→100, or legacy soft/hard). */
function resolveYDomain(c, data, mhTick = null) {
  if (c?.yDomainDynamic) {
    const keys = (c.keys || []).map(([k]) => k);
    let max = 0;
    (data || []).forEach((row) => {
      keys.forEach((k) => {
        const v = Number(row?.[k]);
        if (Number.isFinite(v)) max = Math.max(max, v);
      });
    });
    const mh = mhTick == null || mhTick === "" ? null : Number(mhTick);
    if (mh != null && Number.isFinite(mh)) max = Math.max(max, mh);
    return steppedPctYDomain(max, c.yDomainDynamic);
  }
  return c?.yDomain;
}

/** Rank 1 (best) → tallest bar; keep true rank on the row for tooltips/labels. */
function withRankBarHeights(rows, rankKey = "rank") {
  const ranks = (rows || [])
    .map((r) => Number(r?.[rankKey]))
    .filter((n) => Number.isFinite(n) && n > 0);
  const maxRank = ranks.length ? Math.max(...ranks) : 0;
  return {
    maxRank,
    rows: (rows || []).map((r) => {
      const rank = Number(r?.[rankKey]);
      return {
        ...r,
        _rank_bar: Number.isFinite(rank) && rank > 0 && maxRank > 0
          ? maxRank - rank + 1
          : null,
      };
    }),
  };
}

function VerticalBarChart({ data, c, byRange, onSelectUnit, mhTick = null }) {
  const narrow = useIsNarrow();
  const axis = categoryAxisProps(data.length, narrow);
  const rankKey = c.keys?.[0]?.[0] || "rank";
  // flip180: reverse categories + Y so signed/favourable bars rise from the bottom.
  // barFromBottom / rank: plot inverted rank heights so rank 1 is the tallest bar.
  const { maxRank, rows: rankedRows } = useMemo(
    () => (c.rank ? withRankBarHeights(data, rankKey) : { maxRank: 0, rows: data }),
    [data, c.rank, rankKey],
  );
  const plotData = useMemo(() => {
    const rows = (c.flip180 || (c.barFromBottom && !c.rank)) ? [...rankedRows].reverse() : [...rankedRows];
    if (!c.stack) return rows;
    return rows.map((r) => ({
      ...r,
      _stack_total: stackTotalSec(r, c.keys),
    }));
  }, [rankedRows, c.flip180, c.barFromBottom, c.rank, c.stack, c.keys]);
  // After inverted heights, keep Y normal (0 at bottom) so the tallest bar = best rank.
  const yReversed = !!c.flip180;
  const stackId = c.stack ? "components" : undefined;
  const lastKeyIdx = (c.keys?.length || 0) - 1;
  return (
    <BarChart
      data={plotData}
      margin={{ top: c.stackLabels ? 18 : 10, right: 12, left: 0, bottom: 4 }}
      onClick={(e) => {
        if (!e?.activeLabel || byRange) return;
        onSelectUnit(e.activeLabel);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
      <XAxis
        dataKey="unit"
        interval={0}
        angle={axis.angle}
        textAnchor="end"
        height={axis.height}
        tick={{ fontSize: axis.fontSize, fill: CHART.tick }}
        minTickGap={0}
      />
      <YAxis
        tick={{ fontSize: 11, fill: CHART.tick }}
        tickFormatter={
          c.durationAxis
            ? ((v) => fmtDuration(v))
            : (c.rank && maxRank > 0
              ? ((v) => String(Math.max(1, maxRank - Number(v) + 1)))
              : undefined)
        }
        reversed={yReversed}
        width={c.durationAxis ? 48 : 42}
        domain={
          resolveYDomain(c, plotData, mhTick)
          || (c.durationAxis ? [0, "auto"] : (c.rank && maxRank > 0 ? [0, maxRank] : undefined))
        }
      />
      <Tooltip
        content={
          c.durationAxis
            ? ((tipProps) => (
              <DurationTipBox
                {...tipProps}
                showTotal={!!c.stack}
                extras={c.tooltipExtras || []}
              />
            ))
            : ((tipProps) => (
              <TipBox
                {...tipProps}
                unit={c.tooltipUnit || ""}
                countKeys={c.tooltipCountKeys || null}
                payload={(tipProps.payload || []).filter((p) => p.dataKey !== "_rank_bar")}
                extras={c.rank
                  ? [[rankKey, "Overall rank"], ...(c.tooltipExtras || []), ["category", "Category"]]
                  : (c.tooltipExtras || [])}
              />
            ))
        }
        cursor={{ fill: CHART.cursor }}
      />
      {c.signed && <ReferenceLine y={0} stroke="#334155" />}
      {c.keys.map(([k, name], i) => (
        <Bar
          key={k}
          dataKey={c.rank && i === 0 ? "_rank_bar" : k}
          name={name}
          stackId={stackId}
          fill={(c.keyColors && c.keyColors[i]) || (c.keys.length > 1 ? CHART.dual[i] : CHART.navy)}
          radius={c.stack ? (i === lastKeyIdx ? [2, 2, 0, 0] : [0, 0, 0, 0]) : [2, 2, 0, 0]}
          className={byRange ? undefined : "cursor-pointer"}
          isAnimationActive
          animationDuration={CHART.animationDuration}
        >
          {c.colorByCategory && plotData.map((r) => (
            <Cell
              key={r.unit}
              fill={
                r.category && r.category !== "Not scored"
                  ? mapCategoryColor(r.category)
                  : ((c.keyColors && c.keyColors[i]) || (c.keys.length > 1 ? CHART.dual[i] : CHART.navy))
              }
            />
          ))}
          {c.signed && !c.colorByCategory && !c.keepSeriesColors && plotData.map((r) => (
            <Cell key={r.unit} fill={signedFill(r[k], c.invert)} />
          ))}
          {c.stackLabels && i === lastKeyIdx ? (
            <LabelList
              dataKey="_stack_total"
              position="top"
              formatter={(v) => fmtDuration(v)}
              style={{ fill: CHART.tick, fontSize: 10, fontWeight: 600 }}
            />
          ) : null}
        </Bar>
      ))}
      <MhReferenceLine y={mhTick} kind={c.mhRef || (c.mhScoreLine ? "score" : "score")} />
    </BarChart>
  );
}

/** Dual-axis combo: bars on left axis + area on right axis (e.g. rank + overall score). */
function ComboBarAreaChart({ data, c, byRange, onSelectUnit, mhTick = null }) {
  const narrow = useIsNarrow();
  const axis = categoryAxisProps(data.length, narrow);
  const [barKey, barName] = c.keys[0] || ["rank", "Overall rank"];
  const [areaKey, areaName] = c.areaKey || ["overall_score", "Overall score"];
  // Rank charts: invert bar height so rank 1 is tallest; Ranking / A–Z sort stays left→right.
  const { maxRank, rows: plotData } = useMemo(
    () => (c.rank ? withRankBarHeights(data, barKey) : { maxRank: 0, rows: data }),
    [data, c.rank, barKey],
  );
  const yReversed = !!c.flip180;
  const areaColor = CHART.amber;
  const displayBarKey = c.rank ? "_rank_bar" : barKey;
  return (
    <ComposedChart
      data={plotData}
      margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
      onClick={(e) => {
        if (!e?.activeLabel || byRange) return;
        onSelectUnit(e.activeLabel);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
      <XAxis
        dataKey="unit"
        interval={0}
        angle={axis.angle}
        textAnchor="end"
        height={axis.height}
        tick={{ fontSize: axis.fontSize, fill: CHART.tick }}
        minTickGap={0}
      />
      <YAxis
        yAxisId="left"
        tick={{ fontSize: 11, fill: CHART.tick }}
        tickFormatter={
          c.rank && maxRank > 0
            ? ((v) => String(Math.max(1, maxRank - Number(v) + 1)))
            : undefined
        }
        reversed={yReversed}
        width={42}
        domain={c.rank && maxRank > 0 ? [0, maxRank] : undefined}
      />
      <YAxis
        yAxisId="right"
        orientation="right"
        tick={{ fontSize: 11, fill: CHART.tick }}
        width={44}
        domain={[0, 100]}
      />
      <Tooltip
        content={(tipProps) => {
          const raw = tipProps.payload || [];
          const visible = raw.filter((p) => p.dataKey !== "_rank_bar");
          // Hiding the score area leaves only the inverted rank bar in the payload.
          // TipBox renders nothing when that row is filtered out, so show the real rank instead.
          const payload = visible.length
            ? visible
            : raw.map((p) => (
              p.dataKey === "_rank_bar"
                ? { ...p, dataKey: barKey, name: "Overall rank", value: p.payload?.[barKey] ?? null }
                : p
            ));
          const rankShown = payload.some((p) => p.dataKey === barKey);
          return (
            <TipBox
              {...tipProps}
              payload={payload}
              extras={c.rank
                ? [
                    ...(rankShown ? [] : [[barKey, "Overall rank"]]),
                    ...(c.tooltipExtras || []),
                    ["category", "Category"],
                  ]
                : (c.tooltipExtras || [["category", "Category"]])}
            />
          );
        }}
        cursor={{ fill: CHART.cursor }}
      />
      <Bar
        yAxisId="left"
        dataKey={displayBarKey}
        name={barName}
        fill={CHART.navy}
        radius={[2, 2, 0, 0]}
        className={byRange ? undefined : "cursor-pointer"}
        isAnimationActive
        animationDuration={CHART.animationDuration}
      >
        {plotData.map((r) => (
          <Cell
            key={r.unit}
            fill={
              r.category && r.category !== "Not scored"
                ? mapCategoryColor(r.category)
                : CHART.navy
            }
          />
        ))}
      </Bar>
      {c.hideArea ? null : (
        <Area
          yAxisId="right"
          type="monotone"
          dataKey={areaKey}
          name={areaName}
          stroke={areaColor}
          fill={areaColor}
          fillOpacity={0.22}
          strokeWidth={2}
          baseValue={0}
          dot={false}
          activeDot={{ r: 4 }}
          isAnimationActive
          animationDuration={CHART.animationDuration}
          connectNulls={false}
        />
      )}
      <MhReferenceLine y={mhTick} yAxisId="right" kind={c.mhRef || (c.mhScoreLine ? "score" : "score")} />
    </ComposedChart>
  );
}

function HorizontalBarChart({ data, c, byRange, onSelectUnit }) {
  const narrow = useIsNarrow();
  const yWidth = labelColumnWidth(data, narrow);
  const fontSize = narrow ? (data.length > 28 ? 8 : 9) : (data.length > 36 ? 9 : 10);
  return (
    <BarChart
      data={data}
      layout="vertical"
      margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
      onClick={(e) => {
        if (!e?.activeLabel || byRange) return;
        onSelectUnit(e.activeLabel);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} horizontal={false} />
      <XAxis type="number" tick={{ fontSize: 11, fill: CHART.tick }} />
      <YAxis
        type="category"
        dataKey="unit"
        width={yWidth}
        tick={{ fontSize, fill: CHART.tick }}
        interval={0}
        minTickGap={0}
      />
      <Tooltip content={<TipBox />} cursor={{ fill: CHART.cursor }} />
      {c.keys.length > 1 && (
        <Legend wrapperStyle={{ fontSize: 11 }} verticalAlign="top" height={28} content={<OrderedLegend />} />
      )}
      {c.signed && <ReferenceLine x={0} stroke="#334155" />}
      {c.keys.map(([k, name], i) => (
        <Bar
          key={k}
          dataKey={k}
          name={name}
          fill={c.keys.length > 1 ? CHART.dual[i] : CHART.navy}
          radius={[0, 2, 2, 0]}
          className={byRange ? undefined : "cursor-pointer"}
          isAnimationActive
          animationDuration={CHART.animationDuration}
        >
          {c.signed && data.map((r) => (
            <Cell key={`${r.unit}-${k}`} fill={signedFill(r[k], c.invert)} />
          ))}
        </Bar>
      ))}
    </BarChart>
  );
}

function LinePlotChart({ data, c, byRange, onSelectUnit }) {
  const narrow = useIsNarrow();
  const axis = categoryAxisProps(data.length, narrow);
  return (
    <LineChart
      data={data}
      margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
      onClick={(e) => {
        if (!e?.activeLabel || byRange) return;
        onSelectUnit(e.activeLabel);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
      <XAxis
        dataKey="unit"
        interval={0}
        angle={axis.angle}
        textAnchor="end"
        height={axis.height}
        tick={{ fontSize: axis.fontSize, fill: CHART.tick }}
        minTickGap={0}
      />
      <YAxis tick={{ fontSize: 11, fill: CHART.tick }} width={42} reversed={!!c.rank} />
      <Tooltip content={<TipBox />} cursor={{ stroke: CHART.navySoft, strokeWidth: 1 }} />
      {c.signed && <ReferenceLine y={0} stroke="#334155" />}
      {c.keys.map(([k, name], i) => (
        <Line
          key={k}
          type="monotone"
          dataKey={k}
          name={name}
          stroke={c.keys.length > 1 ? CHART.dual[i] : CHART.navy}
          strokeWidth={2}
          dot={{ r: 3, fill: c.keys.length > 1 ? CHART.dual[i] : CHART.navy, strokeWidth: 0 }}
          activeDot={{ r: 5, className: byRange ? undefined : "cursor-pointer" }}
          isAnimationActive
          animationDuration={CHART.animationDuration}
          connectNulls={false}
        />
      ))}
    </LineChart>
  );
}

function AreaPlotChart({ data, c, byRange, onSelectUnit }) {
  const narrow = useIsNarrow();
  const axis = categoryAxisProps(data.length, narrow);
  // 180° flip vs inverted rank bars: units right→left, Y normal (0 at bottom, area fills upward)
  const plotData = useMemo(() => [...data].reverse(), [data]);
  return (
    <AreaChart
      data={plotData}
      margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
      onClick={(e) => {
        if (!e?.activeLabel || byRange) return;
        onSelectUnit(e.activeLabel);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
      <XAxis
        dataKey="unit"
        interval={0}
        angle={axis.angle}
        textAnchor="end"
        height={axis.height}
        tick={{ fontSize: axis.fontSize, fill: CHART.tick }}
        minTickGap={0}
      />
      <YAxis tick={{ fontSize: 11, fill: CHART.tick }} width={42} />
      <Tooltip content={<TipBox />} cursor={{ stroke: CHART.navySoft, strokeWidth: 1 }} />
      {c.keys.length > 1 && (
        <Legend wrapperStyle={{ fontSize: 11 }} verticalAlign="top" height={28} content={<OrderedLegend />} />
      )}
      {c.signed && <ReferenceLine y={0} stroke="#334155" />}
      {c.keys.map(([k, name], i) => {
        const color = c.keys.length > 1 ? CHART.dual[i] : CHART.navy;
        return (
          <Area
            key={k}
            type="monotone"
            dataKey={k}
            name={name}
            stroke={color}
            fill={color}
            fillOpacity={0.28}
            strokeWidth={2}
            baseValue={0}
            dot={{ r: 2.5, fill: color, strokeWidth: 0 }}
            activeDot={{ r: 5, className: byRange ? undefined : "cursor-pointer" }}
            isAnimationActive
            animationDuration={CHART.animationDuration}
            connectNulls={false}
          />
        );
      })}
    </AreaChart>
  );
}

function DotPlotChart({ data, c, byRange, onSelectUnit }) {
  const [primaryKey, primaryName] = c.keys[0];
  const pointFill = (value) => (c.signed ? signedFill(value, c.invert) : CHART.navy);
  const scatterData = useMemo(
    () => data.map((r, i) => ({
      ...r,
      idx: i,
      _value: r[primaryKey],
    })),
    [data, primaryKey],
  );
  const narrow = useIsNarrow();
  const axis = categoryAxisProps(scatterData.length, narrow);

  return (
    <ScatterChart
      margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
      onClick={(e) => {
        const label = e?.activePayload?.[0]?.payload?.unit;
        if (!label || byRange) return;
        onSelectUnit(label);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
      <XAxis
        type="number"
        dataKey="idx"
        name="unit"
        domain={[-0.5, Math.max(scatterData.length - 0.5, 0.5)]}
        ticks={scatterData.map((d) => d.idx)}
        tickFormatter={(i) => scatterData[i]?.unit || ""}
        interval={0}
        angle={axis.angle}
        textAnchor="end"
        height={axis.height}
        tick={{ fontSize: axis.fontSize, fill: CHART.tick }}
        minTickGap={0}
      />
      <YAxis
        type="number"
        dataKey="_value"
        name={primaryName}
        tick={{ fontSize: 11, fill: CHART.tick }}
      />
      <ZAxis range={[80, 80]} />
      <Tooltip
        cursor={{ strokeDasharray: "3 3" }}
        content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const row = payload[0].payload;
          return (
            <TipBox
              active
              label={row.unit}
              payload={[{ dataKey: primaryKey, name: primaryName, value: row._value, color: pointFill(row._value) }]}
            />
          );
        }}
      />
      {c.signed && <ReferenceLine y={0} stroke="#334155" />}
      <Scatter
        name={primaryName}
        data={scatterData}
        fill={CHART.navy}
        className={byRange ? undefined : "cursor-pointer"}
        isAnimationActive
        animationDuration={CHART.animationDuration}
      >
        {scatterData.map((r) => (
          <Cell key={r.unit} fill={pointFill(r._value)} />
        ))}
      </Scatter>
    </ScatterChart>
  );
}

function median(vals) {
  const nums = vals.filter((v) => v != null && !Number.isNaN(Number(v))).map(Number).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function quadrantFill(x, y, xMid, yMid) {
  const highX = x >= xMid;
  const highY = y >= yMid;
  if (highX && highY) return CHART.emerald; // high load, high rate
  if (!highX && highY) return CHART.navy; // low load, high rate
  if (highX && !highY) return CHART.rose; // high load, low rate
  return CHART.navySoft; // low load, low rate
}

function QuadrantScatterChart({ data, c, byRange, onSelectUnit }) {
  const xKey = c.xKey || "workload_share";
  const yKey = c.yKey || "latest_rate";
  const xLabel = c.xLabel || "X";
  const yLabel = c.yLabel || "Y";

  const points = useMemo(() => (
    data
      .filter((r) => r[xKey] != null && r[yKey] != null && !Number.isNaN(Number(r[xKey])) && !Number.isNaN(Number(r[yKey])))
      .map((r) => ({
        ...r,
        _x: Number(r[xKey]),
        _y: Number(r[yKey]),
      }))
  ), [data, xKey, yKey]);

  const xMid = useMemo(() => median(points.map((p) => p._x)), [points]);
  const yMid = useMemo(() => median(points.map((p) => p._y)), [points]);
  const xHi = useMemo(() => {
    if (!points.length) return 1;
    const xMax = Math.max(...points.map((p) => p._x));
    return niceCeil(Math.max(xMax * 1.08, (xMid || 0) * 1.5), xMax > 8 ? 1 : 0.5);
  }, [points, xMid]);
  const yDomain = useMemo(
    () => steppedPctYDomain(points.length ? Math.max(...points.map((p) => p._y)) : 0),
    [points],
  );

  return (
    <ScatterChart
      margin={{ top: 20, right: 24, left: 10, bottom: 24 }}
      onClick={(e) => {
        const label = e?.activePayload?.[0]?.payload?.unit;
        if (!label || byRange) return;
        onSelectUnit(label);
      }}
    >
      <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} />
      <XAxis
        type="number"
        dataKey="_x"
        name={xLabel}
        domain={[0, xHi]}
        tick={{ fontSize: 11, fill: CHART.tick }}
        label={{ value: xLabel, position: "insideBottom", offset: -8, style: { fill: CHART.tick, fontSize: 11 } }}
      />
      <YAxis
        type="number"
        dataKey="_y"
        name={yLabel}
        domain={yDomain}
        tick={{ fontSize: 11, fill: CHART.tick }}
        width={48}
        label={{ value: yLabel, angle: -90, position: "insideLeft", style: { fill: CHART.tick, fontSize: 11 } }}
      />
      <ZAxis type="number" range={[80, 80]} />
      <Tooltip
        cursor={{ strokeDasharray: "3 3" }}
        content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const row = payload[0].payload;
          return (
            <TipBox
              active
              label={row.unit}
              payload={[
                { dataKey: xKey, name: xLabel, value: row._x, color: CHART.navy },
                { dataKey: yKey, name: yLabel, value: row._y, color: CHART.amber },
              ]}
            />
          );
        }}
      />
      {xMid != null && (
        <ReferenceLine x={xMid} stroke="#64748B" strokeDasharray="4 4" label={{ value: "Median share", position: "insideTopRight", fill: "#64748B", fontSize: 11 }} />
      )}
      {yMid != null && (
        <ReferenceLine y={yMid} stroke="#64748B" strokeDasharray="4 4" label={{ value: "Median rate", position: "insideTopLeft", fill: "#64748B", fontSize: 11 }} />
      )}
      <Scatter
        name="Units"
        data={points}
        fill={CHART.navy}
        className={byRange ? undefined : "cursor-pointer"}
        isAnimationActive={false}
        shape={(props) => {
          const { cx, cy, fill } = props;
          if (cx == null || cy == null || Number.isNaN(cx) || Number.isNaN(cy)) return null;
          return (
            <circle
              cx={cx}
              cy={cy}
              r={6}
              fill={fill || CHART.navy}
              stroke="#fff"
              strokeWidth={1.25}
              className={byRange ? undefined : "cursor-pointer"}
            />
          );
        }}
      >
        {points.map((r) => (
          <Cell key={r.unit} fill={xMid != null && yMid != null ? quadrantFill(r._x, r._y, xMid, yMid) : CHART.navy} />
        ))}
      </Scatter>
    </ScatterChart>
  );
}

function buildChartData(rows, groupBy, hasRanges, chartDef, scoreOpts = {}) {
  // Treat missing eligible as scored when overall_score/rank exists (overview rows vary).
  let base = (rows || []).filter((r) => (
    r?.eligible === true
    || (r?.eligible !== false && (r?.overall_score != null || r?.rank != null || r?.latest_rate != null))
  ));
  if (!base.length) base = (rows || []).filter((r) => r?.included !== false);
  const useRange = chartDef.forceRange ? hasRanges : (groupBy === "range" && hasRanges);
  const legacyRange = useRange && usesLegacyRangeAggregation(scoreOpts.domain, scoreOpts.chartVariant);
  if (useRange) base = aggregateByRange(base, scoreOpts).map(withCyberLakh);
  else base = base.map(withHspReductions);
  if (chartDef.sortAlpha) {
    base = [...base].sort((a, b) => String(a.unit || "").localeCompare(String(b.unit || ""), undefined, { sensitivity: "base" }));
  } else if (chartDef.sortAsc || chartDef.sortDesc) {
    const key = chartDef.sortKey || chartDef.keys?.[0]?.[0];
    const dir = chartDef.sortAsc ? 1 : -1;
    base = [...base].sort((a, b) => {
      const av = key == null ? null : a[key];
      const bv = key == null ? null : b[key];
      if (av == null && bv == null) return String(a.unit || "").localeCompare(String(b.unit || ""));
      if (av == null) return 1;
      if (bv == null) return -1;
      return dir * (Number(av) - Number(bv))
        || (legacyRange ? 0 : ((a.rank ?? 999) - (b.rank ?? 999)))
        || String(a.unit || "").localeCompare(String(b.unit || ""));
    });
  } else if (chartDef.sortTotalAsc) {
    base = [...base].sort((a, b) => {
      const ta = stackTotalSec(a, chartDef.keys);
      const tb = stackTotalSec(b, chartDef.keys);
      return ta - tb || String(a.unit || "").localeCompare(String(b.unit || ""));
    });
  } else if (chartDef.sort || chartDef.rank) {
    base = [...base].sort((a, b) => {
      if (chartDef.rank) return (a.rank ?? 999) - (b.rank ?? 999);
      return (b.overall_score ?? b.marks ?? 0) - (a.overall_score ?? a.marks ?? 0) || (a.rank ?? 0) - (b.rank ?? 0);
    });
  }
  return base;
}

function ChartCard({
  chartDef,
  rows,
  rangeRows = null,
  groupBy,
  hasRanges,
  geometry,
  byRange,
  onSelectUnit,
  filterLabel,
  domain,
  maharashtraScore,
  maharashtraRate,
  maharashtraBeyondRate,
  maharashtraChange,
  maharashtraTime,
  maharashtraTimeImprovement,
  maharashtraFreeze,
  maharashtraRecovery,
  maharashtraScoreDelta,
  maharashtraPerf,
  maharashtraAccidents,
  chartVariant,
  policy = null,
  compareMode = true,
}) {
  const narrow = useIsNarrow();
  const scoreOpts = { domain, compareMode, chartVariant, policy };
  // Selected period: hide compare-only charts/tabs (Base vs Latest rates, Improvement, Change).
  const tabOptions = useMemo(() => {
    const tabs = chartDef.tabs || null;
    if (!tabs?.length) return null;
    if (compareMode) return tabs;
    return tabs.filter((t) => !t.compareOnly);
  }, [chartDef.tabs, compareMode]);
  const [tabId, setTabId] = useState(tabOptions?.[0]?.id || null);
  useEffect(() => {
    if (!tabOptions?.length) return;
    if (!tabOptions.some((t) => t.id === tabId)) {
      setTabId(tabOptions[0].id);
    }
  }, [tabOptions, tabId]);
  const activeDef = useMemo(() => {
    if (!tabOptions?.length) return chartDef;
    return tabOptions.find((t) => t.id === tabId) || tabOptions[0];
  }, [chartDef, tabOptions, tabId]);

  const effectiveGroupBy = groupBy;
  const lockedToRange = !!(activeDef.forceRange && hasRanges);
  const cardByRange = lockedToRange || byRange;
  const [hiddenCategories, setHiddenCategories] = useState([]);
  const [unitSort, setUnitSort] = useState(() => (
    (chartDef.sortAsc || chartDef.sortDesc || chartDef.rank) ? "rank" : "alpha"
  ));
  useEffect(() => {
    setHiddenCategories([]);
  }, [chartDef.id, tabId]);
  useEffect(() => {
    // Ranking-oriented combo charts default to Ranking; others stay A–Z until the user switches.
    if (activeDef.forceGeometry === "barArea") {
      setUnitSort((activeDef.sortAsc || activeDef.sortDesc || activeDef.rank) ? "rank" : "alpha");
    }
  }, [chartDef.id, tabId, activeDef.forceGeometry, activeDef.sortAsc, activeDef.sortDesc, activeDef.rank]);
  const sourceData = useMemo(() => {
    const chartRows = cardByRange && rangeRows?.length ? rangeRows : rows;
    let next = buildChartData(chartRows, effectiveGroupBy, hasRanges, activeDef, scoreOpts);
    const legacyRange = cardByRange && usesLegacyRangeAggregation(domain, chartVariant);
    if (activeDef.categoryFromMetricRank && (!cardByRange || legacyRange)) {
      const key = activeDef.keys?.[0]?.[0];
      if (key) {
        next = withMetricRankCategories(next, key, {
          ascending: !!activeDef.sortAsc || !activeDef.sortDesc,
        });
      }
    }
    return next;
  }, [rows, rangeRows, effectiveGroupBy, hasRanges, activeDef, cardByRange, domain, compareMode, chartVariant, policy]);
  const isQuadrant = !!activeDef.quadrant;
  const activeGeometry = isQuadrant ? "quadrant" : (activeDef.forceGeometry || (activeDef.signed ? geometry : "bar"));
  const usesCategoryLegend = activeGeometry === "barArea" || !!activeDef.colorByCategory || !!activeDef.categoryFromMetricRank;
  const categoryLegendItems = cardByRange && !usesLegacyRangeAggregation(domain, chartVariant)
    ? RANGE_CATEGORY_LEGEND
    : (activeDef.categoryLegend || MAP_LEGEND);
  const data = useMemo(() => {
    let next = sourceData;
    if (usesCategoryLegend && hiddenCategories.length > 0) {
      const hidden = new Set(hiddenCategories);
      next = next.filter((row) => {
        const raw = row.category;
        const mapped = legendCategoryLabel(raw);
        return !hidden.has(raw) && !hidden.has(mapped);
      });
    }
    if (activeGeometry !== "barArea") return next;
    const sorted = [...next];
    if (unitSort === "alpha") {
      sorted.sort((a, b) => String(a.unit || "").localeCompare(String(b.unit || ""), undefined, { sensitivity: "base" }));
    } else if (activeDef.sortAsc || activeDef.sortDesc) {
      const key = activeDef.keys?.[0]?.[0];
      const dir = activeDef.sortAsc ? 1 : -1;
      sorted.sort((a, b) => {
        const av = key == null ? null : a[key];
        const bv = key == null ? null : b[key];
        if (av == null && bv == null) return String(a.unit || "").localeCompare(String(b.unit || ""));
        if (av == null) return 1;
        if (bv == null) return -1;
        return dir * (Number(av) - Number(bv))
          || (cardByRange && usesLegacyRangeAggregation(domain, chartVariant) ? 0 : ((a.rank ?? 999) - (b.rank ?? 999)))
          || String(a.unit || "").localeCompare(String(b.unit || ""));
      });
    } else {
      sorted.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || String(a.unit || "").localeCompare(String(b.unit || "")));
    }
    return sorted;
  }, [sourceData, activeGeometry, hiddenCategories, unitSort, usesCategoryLegend, activeDef, cardByRange, domain]);
  const toggleCategory = (label) => {
    setHiddenCategories((prev) => (prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]));
  };
  const scopeNoun = cardByRange ? "range" : "unit";
  const title = typeof activeDef.titleByScope === "function"
    ? activeDef.titleByScope(scopeNoun, { filterLabel })
    : isQuadrant
      ? `${activeDef.title} (${scopeNoun})`
      : `${activeDef.title} by ${scopeNoun}`;
  const explain = useMemo(() => {
    if (domain === "cybercrime") {
      return buildCyberPanelChartExplain({
        def: activeDef,
        chartId: chartDef.id,
        title,
        byRange: cardByRange,
        compareMode,
        filterLabel,
        maharashtraScore,
        maharashtraRate,
        maharashtraFreeze,
        maharashtraRecovery,
        maharashtraScoreDelta,
        maharashtraPerf,
      });
    }
    if (domain === "conviction") {
      return buildConvictionPanelChartExplain({
        def: activeDef,
        chartId: chartDef.id,
        title,
        byRange: cardByRange,
        compareMode,
        filterLabel,
        maharashtraScore,
        maharashtraRate,
        maharashtraChange,
      });
    }
    if (domain === "timeliness") {
      return buildTimelinessPanelChartExplain({
        def: activeDef,
        chartId: chartDef.id,
        title,
        byRange: cardByRange,
        compareMode,
        filterLabel,
        maharashtraScore,
        maharashtraRate,
        maharashtraBeyondRate,
        maharashtraChange,
      });
    }
    if (domain === "emergency112") {
      return buildE112PanelChartExplain({
        def: activeDef,
        chartId: chartDef.id,
        title,
        byRange: cardByRange,
        compareMode,
        filterLabel,
        maharashtraScore,
        maharashtraRate,
        maharashtraTime,
        maharashtraTimeImprovement,
      });
    }
    if (domain === "hsp") {
      return buildHspPanelChartExplain({
        def: activeDef,
        chartId: chartDef.id,
        title,
        byRange: cardByRange,
        compareMode,
        filterLabel,
        maharashtraScore,
        maharashtraRate,
        maharashtraChange,
        maharashtraAccidents,
      });
    }
    if (domain === "training") {
      return buildTrainingPanelChartExplain({
        def: activeDef,
        chartId: chartDef.id,
        title,
        byRange: cardByRange,
        compareMode,
        filterLabel,
        maharashtraScore,
        maharashtraRate,
        chartVariant: chartVariant === "firing" ? "firing" : "training",
      });
    }
    return resolveChartExplain(domain, activeDef);
  }, [
    domain,
    activeDef,
    chartDef.id,
    title,
    cardByRange,
    compareMode,
    filterLabel,
    maharashtraScore,
    maharashtraRate,
    maharashtraFreeze,
    maharashtraRecovery,
    maharashtraScoreDelta,
    maharashtraPerf,
    maharashtraChange,
    maharashtraBeyondRate,
    maharashtraTime,
    maharashtraTimeImprovement,
    maharashtraAccidents,
    chartVariant,
  ]);
  const countLabel = cardByRange ? `${data.length} ranges` : `${data.length} units`;
  const height = chartBodyHeight(data.length, activeGeometry, narrow);
  const mhKind = activeDef.mhRef || (activeDef.mhScoreLine ? "score" : null);
  const mhAccidentsTick = (() => {
    const n = Number(maharashtraAccidents);
    if (Number.isFinite(n)) return n;
    return meanUnitAccidents(sourceData);
  })();
  const rangeStatewide = cardByRange && !usesLegacyRangeAggregation(domain, chartVariant) && domain !== "conviction"
    ? scoreStatewideOnRangeScale(rangeRows?.length ? rangeRows : rows, sourceData, domain, scoreOpts)
    : null;
  const mhTick = mhRefTick(mhKind, {
    // Conviction MH stays on the statewide KPI so unit selection does not change the tick.
    score: cardByRange && !usesLegacyRangeAggregation(domain, chartVariant) && domain !== "conviction" && rangeStatewide?.overall_score != null
      ? rangeStatewide.overall_score
      : maharashtraScore,
    rate: maharashtraRate,
    beyond: maharashtraBeyondRate,
    change: maharashtraChange,
    time: maharashtraTime,
    timeImp: maharashtraTimeImprovement,
    freeze: maharashtraFreeze,
    recovery: maharashtraRecovery,
    scoreDelta: cardByRange && !usesLegacyRangeAggregation(domain, chartVariant) && domain !== "conviction" && rangeStatewide?.score_delta != null
      ? rangeStatewide.score_delta
      : maharashtraScoreDelta,
    perf: maharashtraPerf,
    accidents: mhAccidentsTick,
  });

  let chart;
  if (data.length === 0) {
    chart = null;
  } else if (isQuadrant) {
    chart = <QuadrantScatterChart data={data} c={activeDef} byRange={cardByRange} onSelectUnit={onSelectUnit} />;
  } else if (activeGeometry === "horizontal") {
    chart = <HorizontalBarChart data={data} c={activeDef} byRange={cardByRange} onSelectUnit={onSelectUnit} />;
  } else if (activeGeometry === "line") {
    chart = <LinePlotChart data={data} c={activeDef} byRange={cardByRange} onSelectUnit={onSelectUnit} />;
  } else if (activeGeometry === "area") {
    chart = <AreaPlotChart data={data} c={activeDef} byRange={cardByRange} onSelectUnit={onSelectUnit} />;
  } else if (activeGeometry === "barArea") {
    chart = <ComboBarAreaChart data={data} c={activeDef} byRange={cardByRange} onSelectUnit={onSelectUnit} mhTick={mhTick} />;
  } else if (activeGeometry === "dots") {
    chart = <DotPlotChart data={data} c={activeDef} byRange={cardByRange} onSelectUnit={onSelectUnit} />;
  } else {
    chart = (
      <VerticalBarChart
        data={data}
        c={activeDef}
        byRange={cardByRange}
        onSelectUnit={onSelectUnit}
        mhTick={mhTick}
      />
    );
  }

  const tabSwitch = tabOptions?.length > 1 ? (
    <PillSwitch
      value={activeDef.id}
      onChange={setTabId}
      options={tabOptions.map((t) => ({ id: t.id, label: t.label }))}
      testId={`chart-tab-${chartDef.id}`}
      ariaLabel={`${chartDef.label || chartDef.id} chart view`}
      cols={tabOptions.length}
    />
  ) : null;
  const sortSwitch = activeGeometry === "barArea" ? (
    <PillSwitch
      value={unitSort}
      onChange={setUnitSort}
      options={UNIT_SORT_OPTS}
      testId={`chart-sort-${chartDef.id}`}
      ariaLabel="Unit sort"
      cols={2}
    />
  ) : null;
  const headerRight = sortSwitch || tabSwitch ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {sortSwitch}
      {tabSwitch}
    </div>
  ) : null;

  const titleNode = (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{toProperCase(title)}</span>
      <ChartExplainButton explain={explain} testId={`chart-info-${chartDef.id}-${activeDef.id}`} />
    </span>
  );

  if ((!compareMode && chartDef.compareOnly) || (chartDef.tabs?.length && !tabOptions?.length)) {
    return null;
  }

  return (
    <Panel
      testId={`chart-card-${chartDef.id}`}
      title={titleNode}
      subtitle={`${activeDef.unit} · ${filterLabel} · ${countLabel}${lockedToRange ? " · always by range" : ""}${isQuadrant ? " · green = high share & high rate · red = high share & low rate" : ""}`}
      right={headerRight}
    >
      {sourceData.length === 0 || (data.length === 0 && !usesCategoryLegend) || (!chart && !usesCategoryLegend) ? (
        <div className="h-[280px] flex items-center justify-center text-sm text-slate-500" data-testid={`chart-empty-${chartDef.id}`}>
          No score-eligible units match the current filters.
        </div>
      ) : (
        <div className="w-full min-w-0">
          {data.length === 0 || !chart ? (
            <div className="h-[280px] flex items-center justify-center text-sm text-slate-500" data-testid={`chart-empty-${chartDef.id}`}>
              No units in the selected categories. Click a category to show it.
            </div>
          ) : (
            <div
              className={`w-full min-w-0 ${isQuadrant ? "overflow-visible" : "overflow-hidden"}`}
              style={{ height, width: "100%" }}
              data-testid={`chart-geometry-${chartDef.id}-${activeGeometry}`}
            >
              <ResponsiveContainer width="100%" height="100%">
                {chart}
              </ResponsiveContainer>
            </div>
          )}
          {(activeGeometry === "bar" || activeGeometry === "line") && (activeDef.keys?.length || 0) > 1 && !activeDef.colorByCategory ? (
            <SeriesKeysLegend keys={activeDef.keys} colors={activeDef.keyColors} />
          ) : null}
          {activeGeometry === "barArea" ? (
            <ComboCategoryLegend
              areaName={activeDef.areaKey?.[1] || "Overall score"}
              areaColor={CHART.amber}
              showArea={!activeDef.hideArea}
              items={categoryLegendItems}
              hidden={hiddenCategories}
              onToggle={toggleCategory}
            />
          ) : null}
          {activeDef.colorByCategory && activeGeometry !== "barArea" ? (
            <ComboCategoryLegend
              showArea={false}
              items={categoryLegendItems}
              hidden={hiddenCategories}
              onToggle={toggleCategory}
              testId={`chart-category-legend-${chartDef.id}`}
            />
          ) : null}
          {mhKind ? (
            <p className="pt-1 text-[11px] text-slate-500" data-testid="chart-mh-score-line-note">
              Orange dashed line = {mhRefLabel(mhKind)}{" "}
              <span className="font-bold text-slate-800">
                {mhTick == null
                  ? "—"
                  : mhKind === "change"
                    ? `${mhTick > 0 ? "+" : ""}${fmt(mhTick, 1)} pp`
                    : mhKind === "score_delta"
                      ? `${mhTick > 0 ? "+" : ""}${fmt(mhTick, 1)}`
                      : mhKind === "time_imp"
                        ? `${mhTick > 0 ? "+" : ""}${fmt(mhTick, 1)}%`
                        : mhKind === "time"
                          ? fmtDuration(mhTick)
                          : (mhKind === "rate" || mhKind === "conviction_rate" || mhKind === "within_time_rate"
                            || mhKind === "beyond" || mhKind === "detection" || mhKind === "freeze"
                            || mhKind === "recovery" || mhKind === "training_rate")
                            ? `${fmt(mhTick, 1)}%`
                            : fmt(mhTick, 1)}
              </span>
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

function renderChartGrid(chartDefs, props) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
      {chartDefs.map((chartDef) => (
        <div key={chartDef.id} className={chartDef.tabs || chartDef.wide ? "md:col-span-2" : undefined}>
          <ChartCard chartDef={chartDef} {...props} />
        </div>
      ))}
    </div>
  );
}

export default function ChartsPanel({
  domain,
  rows,
  /** Full range cohort for by-range aggregation; keeps range values stable when a unit is selected. */
  rangeRows = null,
  onSelectUnit,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraBeyondRate,
  maharashtraChange,
  maharashtraTime,
  maharashtraTimeImprovement,
  maharashtraFreeze,
  maharashtraRecovery,
  maharashtraScoreDelta,
  maharashtraPerf,
  maharashtraAccidents,
  chartVariant,
  footnote,
  hideGroupSwitch = false,
  includeChartIds,
  compareMode = true,
  testId,
  groupBy: groupByProp,
  onGroupByChange,
}) {
  const api = useApi();
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    let alive = true;
    api("get", "/policy")
      .then((r) => { if (alive) setPolicy(r?.policy || r || null); })
      .catch(() => { if (alive) setPolicy(null); });
    return () => { alive = false; };
  }, [api]);
  const [internalGroupBy, setInternalGroupBy] = useState(domain === "training" ? "range" : "unit");
  const groupBy = groupByProp === "range" || groupByProp === "unit" ? groupByProp : internalGroupBy;
  const setGroupBy = (next) => {
    if (typeof onGroupByChange === "function") onGroupByChange(next);
    if (groupByProp !== "range" && groupByProp !== "unit") setInternalGroupBy(next);
  };
  const defs = useMemo(() => {
    let list = domain === "training" && chartVariant === "firing"
      ? (CHARTS.firing || [])
      : (CHARTS[domain] || []);
    if (includeChartIds?.length) {
      const allow = new Set(includeChartIds);
      list = list.filter((d) => allow.has(d.id));
    }
    if (!compareMode) {
      list = list.filter((d) => !d.compareOnly);
    }
    return list;
  }, [domain, chartVariant, includeChartIds, compareMode]);
  const rangeSource = rangeRows?.length ? rangeRows : rows;
  const hasRanges = useMemo(
    () => rows.some((r) => r.range) || rangeSource.some((r) => r.range),
    [rows, rangeSource],
  );
  const byRange = groupBy === "range" && hasRanges;
  // Always-by-range charts sit above the Unit Charts toolbar
  const pinnedRangeDefs = useMemo(() => defs.filter((d) => d.forceRange), [defs]);
  const unitDefs = useMemo(() => defs.filter((d) => !d.forceRange), [defs]);
  const cardProps = {
    domain,
    rows,
    rangeRows: rangeSource,
    groupBy,
    hasRanges,
    geometry: "bar",
    byRange,
    onSelectUnit,
    filterLabel,
    maharashtraScore,
    maharashtraRate,
    maharashtraBeyondRate,
    maharashtraChange,
    maharashtraTime,
    maharashtraTimeImprovement,
    maharashtraFreeze,
    maharashtraRecovery,
    maharashtraScoreDelta,
    maharashtraPerf,
    maharashtraAccidents,
    chartVariant,
    policy,
    compareMode,
  };
  const note = footnote ?? (byRange
    ? (usesLegacyRangeAggregation(domain, chartVariant)
      ? "Values show each range aggregated from its units. Switch to Unit to open a worked score explanation."
      : "Range scores, ranks, and categories are recalculated from each range's summed raw counts. Switch to Unit to open a worked score explanation.")
    : "Click a bar or point to open that unit's worked score explanation. The ranking table below is the accessible table equivalent.");

  return (
    <div className="space-y-4" data-testid={testId || `chart-panel-${domain}`}>
      {pinnedRangeDefs.length > 0 && (
        <div className="space-y-3" data-testid="chart-pinned-range">
          <div>
            <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">Range Charts</div>
            <p className="text-xs text-slate-500 mt-0.5">
              {pinnedRangeDefs.length} views · {filterLabel} · always by range
            </p>
          </div>
          {renderChartGrid(pinnedRangeDefs, cardProps)}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">Unit Charts</div>
          <p className="text-xs text-slate-500 mt-0.5">
            {unitDefs.length} views · {filterLabel}
            {byRange ? " · grouped by range" : " · by unit"}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {hasRanges && !hideGroupSwitch && (
            <PillSwitch
              value={groupBy}
              onChange={setGroupBy}
              options={[{ id: "range", label: "Range" }, { id: "unit", label: "Unit" }]}
              testId="chart-group-switch"
              ariaLabel="Chart grouping"
              cols={2}
            />
          )}
        </div>
      </div>

      {renderChartGrid(unitDefs, cardProps)}

      {note ? <p className="text-[11px] text-slate-500">{note}</p> : null}
    </div>
  );
}
